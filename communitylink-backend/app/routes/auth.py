from datetime import date, datetime
from flask import Blueprint, request, jsonify, current_app
from flask_jwt_extended import create_access_token, jwt_required, get_jwt_identity
from ..extensions import db, bcrypt
from ..models import User
from ..utils import age_from_dob, send_mail, notify

auth_bp = Blueprint('auth', __name__)


@auth_bp.post('/register')
def register():
    data = request.get_json()
    name     = (data.get('name') or '').strip()
    email    = (data.get('email') or '').strip().lower()
    password = data.get('password') or ''
    country  = (data.get('country') or '').strip()
    dob      = data.get('dob')
    user_type = data.get('user_type', 'community')

    errors = []
    if not name:                          errors.append('Full name is required.')
    if not email or '@' not in email:     errors.append('Valid email is required.')
    if len(password) < 8:                 errors.append('Password must be at least 8 characters.')
    if not any(c.isupper() for c in password): errors.append('Password must contain an uppercase letter.')
    if not any(c.isdigit() for c in password): errors.append('Password must contain a number.')
    if not country:                       errors.append('Country is required.')
    if user_type == 'community' and age_from_dob(dob) < 15:
        errors.append('You must be at least 15 years old.')
    if errors:
        return jsonify({'errors': errors}), 422

    if User.query.filter_by(email=email).first():
        return jsonify({'errors': ['An account with this email already exists.']}), 409

    user = User(
        name=name, email=email,
        password_hash=bcrypt.generate_password_hash(password).decode(),
        country=country, dob=date.fromisoformat(dob) if user_type == 'community' and dob else None,
        user_type=user_type,
    )
    db.session.add(user)
    try:
        db.session.commit()
    except Exception as e:
        db.session.rollback()
        return jsonify({'errors': [str(e)]}), 500

    notify(user, 'Welcome to CommunityLink!', type='system')
    db.session.commit()

    access_token = create_access_token(identity=str(user.id))
    return jsonify({'token': access_token, 'user': user.to_dict()}), 201


@auth_bp.post('/login')
def login():
    data     = request.get_json()
    email    = (data.get('email') or '').strip().lower()
    password = data.get('password') or ''

    user = User.query.filter_by(email=email).first()
    if not user:
        return jsonify({'errors': ['Incorrect email or password.']}), 401

    # FR-1.3 — lock the account after 5 failed attempts within a 10-minute window
    if user.is_locked():
        return jsonify({'errors': ['Too many failed attempts. Try again in a few minutes.']}), 423

    if not bcrypt.check_password_hash(user.password_hash, password):
        user.register_failed_login()
        db.session.commit()
        if user.is_locked():
            return jsonify({'errors': ['Too many failed attempts. Account locked for 10 minutes.']}), 423
        return jsonify({'errors': ['Incorrect email or password.']}), 401

    if user.is_suspended:
        return jsonify({'errors': ['This account has been suspended. Contact an administrator.']}), 403

    user.register_successful_login()
    db.session.commit()

    token = create_access_token(identity=str(user.id))
    return jsonify({'token': token, 'user': user.to_dict()}), 200


@auth_bp.get('/me')
@jwt_required()
def me():
    user = User.query.get_or_404(int(get_jwt_identity()))
    return jsonify(user.to_dict()), 200


@auth_bp.put('/profile')
@jwt_required()
def update_profile():
    """FR-1.5 — update name, bio, interests, goals, location, profile photo.
    Also handles FR-7.3 notification preferences."""
    user = User.query.get_or_404(int(get_jwt_identity()))
    data = request.get_json() or {}

    if 'name' in data:
        name = (data.get('name') or '').strip()
        if not name:
            return jsonify({'errors': ['Full name cannot be empty.']}), 422
        user.name = name
    if 'bio' in data:           user.bio = (data.get('bio') or '').strip()[:1000]
    if 'location' in data:      user.location = (data.get('location') or '').strip()[:120]
    if 'interests' in data:     user.interests = (data.get('interests') or '').strip()[:500]
    if 'goals' in data:         user.goals = (data.get('goals') or '').strip()[:500]
    if 'profile_photo' in data: user.profile_photo = (data.get('profile_photo') or '').strip()[:300]
    if 'notify_email' in data:  user.notify_email = bool(data.get('notify_email'))

    try:
        db.session.commit()
    except Exception as e:
        db.session.rollback()
        return jsonify({'errors': [str(e)]}), 500
    return jsonify(user.to_dict()), 200


# ── FR-1.4 Password recovery ─────────────────────────────────────────────────

@auth_bp.post('/forgot-password')
def forgot_password():
    data = request.get_json() or {}
    email = (data.get('email') or '').strip().lower()
    user = User.query.filter_by(email=email).first()

    resp = {'message': 'If that email exists, a reset link has been sent.'}
    if user:
        token = user.new_reset_token()
        db.session.commit()
        reset_link = f"{current_app.config.get('FRONTEND_URL', '')}/?reset_token={token}"
        send_mail(user.email, 'Reset your CommunityLink password',
                  f"Hi {user.name},\n\nReset your password (valid for 1 hour):\n{reset_link}\n\n"
                  f"If you didn't request this, you can ignore this email.\n")
        if current_app.debug:
            resp['dev_reset_link'] = reset_link
    # Deliberately return the same response whether or not the email exists,
    # so the endpoint can't be used to enumerate registered accounts.
    return jsonify(resp), 200


@auth_bp.post('/reset-password')
def reset_password():
    data = request.get_json() or {}
    token = data.get('token')
    password = data.get('password') or ''

    if not token:
        return jsonify({'errors': ['Reset token is required.']}), 422

    errors = []
    if len(password) < 8:                       errors.append('Password must be at least 8 characters.')
    if not any(c.isupper() for c in password):   errors.append('Password must contain an uppercase letter.')
    if not any(c.isdigit() for c in password):   errors.append('Password must contain a number.')
    if errors:
        return jsonify({'errors': errors}), 422

    user = User.query.filter_by(reset_token=token).first()
    if not user or not user.reset_token_expires or user.reset_token_expires < datetime.utcnow():
        return jsonify({'errors': ['Invalid or expired reset link.']}), 400

    user.password_hash = bcrypt.generate_password_hash(password).decode()
    user.reset_token = None
    user.reset_token_expires = None
    user.register_successful_login()  # also clears any lockout
    db.session.commit()
    return jsonify({'message': 'Password updated. You can now log in.'}), 200


# ── FR-1.6 Account deletion (GDPR right to erasure — BR-6) ───────────────────

@auth_bp.delete('/account')
@jwt_required()
def delete_account():
    user = User.query.get_or_404(int(get_jwt_identity()))
    data = request.get_json(silent=True) or {}
    if not bcrypt.check_password_hash(user.password_hash, data.get('password') or ''):
        return jsonify({'errors': ['Incorrect password.']}), 401

    # Cascades remove bookmarks, reviews, notifications (see relationships in models.py).
    # Organisations/opportunities created by this user are retained for org history but
    # personal fields are already isolated on the User row being purged.
    db.session.delete(user)
    db.session.commit()
    return jsonify({'message': 'Account and personal data permanently deleted.'}), 200
