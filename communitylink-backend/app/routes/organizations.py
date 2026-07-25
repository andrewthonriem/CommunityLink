import secrets
from flask import Blueprint, request, jsonify, current_app
from flask_jwt_extended import get_jwt_identity
from ..extensions import db, bcrypt
from ..models import Organisation, Opportunity, User, OrgStaff
from ..utils import require_role, user_org, notify, send_mail

orgs_bp = Blueprint('organizations', __name__)

MAX_STAFF = 5  # FR-4.5


@orgs_bp.post('/register')
@require_role('org', 'admin', 'community')
def register_org():
    user_id = int(get_jwt_identity())
    if Organisation.query.filter_by(created_by=user_id).first():
        return jsonify({'error': 'You already have a registered organisation.'}), 409

    data = request.get_json()
    name = (data.get('name') or '').strip()
    if not name:
        return jsonify({'errors': ['Organisation name is required.']}), 422
    if not data.get('org_type'):
        return jsonify({'errors': ['Organisation type is required.']}), 422
    if not data.get('country'):
        return jsonify({'errors': ['Country is required.']}), 422
    if Organisation.query.filter_by(name=name).first():
        return jsonify({'errors': ['An organisation with this name already exists.']}), 409

    org = Organisation(
        name=name,
        org_type=data['org_type'],
        country=data['country'],
        contact_email=data.get('contact_email', ''),
        website=data.get('website', ''),
        description=data.get('description', ''),
        created_by=user_id
    )
    db.session.add(org)

    # Upgrade user type to 'org'
    user = User.query.get(user_id)
    if user:
        user.user_type = 'org'

    db.session.commit()
    return jsonify(org.to_dict()), 201


@orgs_bp.get('/mine')
@require_role('org', 'admin')
def my_org():
    user_id = int(get_jwt_identity())
    org = user_org(user_id)
    if not org:
        return jsonify(None), 200
    return jsonify(org.to_dict()), 200


@orgs_bp.get('/my-listings')
@require_role('org', 'admin')
def my_listings():
    user_id = int(get_jwt_identity())
    org = user_org(user_id)
    if not org:
        return jsonify([]), 200
    listings = Opportunity.query.filter_by(org_id=org.id).all()
    return jsonify([o.to_dict() for o in listings]), 200


@orgs_bp.get('/')
def list_orgs():
    orgs = Organisation.query.filter_by(is_approved=True).all()
    return jsonify([o.to_dict() for o in orgs]), 200


# ── FR-4.4 Engagement Analytics Dashboard ─────────────────────────────────────

@orgs_bp.get('/analytics')
@require_role('org', 'admin')
def analytics():
    org = user_org(int(get_jwt_identity()))
    if not org:
        return jsonify({'error': 'No organisation found for this account.'}), 404

    listings = Opportunity.query.filter_by(org_id=org.id).all()
    per_listing = [{
        'id':          o.id,
        'title':       o.title,
        'status':      o.status,
        'views':       o.views or 0,
        'saves':       o.saves or 0,
        'rating':      o.avg_rating(),
        'reviewCount': len(o.reviews),
    } for o in listings]

    return jsonify({
        'org': org.to_dict(),
        'totals': {
            'listings':    len(listings),
            'live':        sum(1 for o in listings if o.status == 'approved'),
            'total_views': sum(o.views or 0 for o in listings),
            'total_saves': sum(o.saves or 0 for o in listings),
        },
        'listings': per_listing,
    }), 200


# ── FR-4.5 Multiple Staff Accounts (up to 5 per organisation) ────────────────

@orgs_bp.get('/staff')
@require_role('org', 'admin')
def list_staff():
    org = user_org(int(get_jwt_identity()))
    if not org:
        return jsonify({'error': 'No organisation found for this account.'}), 404
    return jsonify([s.to_dict() for s in org.staff]), 200


@orgs_bp.post('/staff/invite')
@require_role('org', 'admin')
def invite_staff():
    """Invites a colleague by email. If they don't have a CommunityLink account
    yet, one is created with a temporary password (sent by email/dev-log)."""
    user_id = int(get_jwt_identity())
    org = Organisation.query.filter_by(created_by=user_id).first()
    if not org:
        return jsonify({'error': 'Only the organisation owner can invite staff.'}), 403
    if len(org.staff) >= MAX_STAFF:
        return jsonify({'errors': [f'This organisation already has the maximum of {MAX_STAFF} staff accounts.']}), 422

    data = request.get_json() or {}
    email = (data.get('email') or '').strip().lower()
    name  = (data.get('name') or email.split('@')[0]).strip()
    if not email or '@' not in email:
        return jsonify({'errors': ['A valid email is required.']}), 422

    invitee = User.query.filter_by(email=email).first()
    temp_password = None
    if not invitee:
        temp_password = secrets.token_urlsafe(9)
        invitee = User(
            name=name, email=email,
            password_hash=bcrypt.generate_password_hash(temp_password).decode(),
            country=org.country, user_type='org', is_verified=False,
        )
        db.session.add(invitee)
        db.session.flush()  # assign invitee.id before use below

    if OrgStaff.query.filter_by(org_id=org.id, user_id=invitee.id).first():
        return jsonify({'errors': ['This person is already staff on this organisation.']}), 409

    staff = OrgStaff(org_id=org.id, user_id=invitee.id)
    db.session.add(staff)

    body = (f'You have been added as staff on "{org.name}" on CommunityLink.\n'
            + (f'Temporary password: {temp_password}\nPlease log in and change it from your profile.\n'
               if temp_password else 'Log in with your existing CommunityLink account to access the org dashboard.\n'))
    send_mail(invitee.email, f'You were added to {org.name} on CommunityLink', body)
    notify(invitee, f'You were added as staff on "{org.name}".', type='system', link='/org-portal')

    db.session.commit()
    return jsonify(staff.to_dict()), 201


@orgs_bp.delete('/staff/<int:staff_id>')
@require_role('org', 'admin')
def remove_staff(staff_id):
    user_id = int(get_jwt_identity())
    org = Organisation.query.filter_by(created_by=user_id).first()
    if not org:
        return jsonify({'error': 'Only the organisation owner can remove staff.'}), 403
    staff = OrgStaff.query.filter_by(id=staff_id, org_id=org.id).first_or_404()
    db.session.delete(staff)
    db.session.commit()
    return jsonify({'deleted': staff_id}), 200
