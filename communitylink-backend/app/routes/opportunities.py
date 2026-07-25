import os
import uuid
from datetime import date, timedelta
from flask import Blueprint, request, jsonify, make_response, current_app
from flask_jwt_extended import jwt_required, get_jwt_identity
from werkzeug.utils import secure_filename
from ..extensions import db
from ..models import Opportunity, Bookmark, Review, Report, User, ForumPost
from ..utils import require_role, notify, user_org
import time

ALLOWED_EXT = {'png', 'jpg', 'jpeg', 'gif', 'webp'}

def _save_poster(file):
    ext = file.filename.rsplit('.', 1)[-1].lower()
    if ext not in ALLOWED_EXT:
        return None, 'Invalid image type. Allowed: png, jpg, jpeg, gif, webp.'
    folder = current_app.config['UPLOAD_FOLDER']
    os.makedirs(folder, exist_ok=True)
    filename = f"{uuid.uuid4().hex}.{ext}"
    file.save(os.path.join(folder, filename))
    return f'/uploads/{filename}', None

opps_bp = Blueprint('opportunities', __name__)

_opps_cache = {}  # { cache_key: (timestamp, data) }
CACHE_TTL = 30  # seconds — short TTL so new approvals show quickly


@opps_bp.get('/')
def list_opportunities():
    query      = request.args.get('q', '').lower()
    opp_type   = request.args.get('type')
    location   = request.args.get('location')
    deadline_status = request.args.get('deadline_status')  # FR-2.5: open|closing_7|closing_30
    cache_key = f'{query}|{opp_type}|{location}|{deadline_status}'

    if not query and cache_key in _opps_cache:
        ts, cached = _opps_cache[cache_key]
        if time.time() - ts < CACHE_TTL:
            resp = make_response(jsonify(cached), 200)
            resp.headers['X-Cache'] = 'HIT'
            return resp

    opps = Opportunity.query.filter_by(status='approved').filter(
        db.or_(Opportunity.deadline.is_(None), Opportunity.deadline >= date.today())
    )
    if query:
        opps = opps.filter(
            db.or_(
                Opportunity.title.ilike(f'%{query}%'),
                Opportunity.org_name.ilike(f'%{query}%'),
                Opportunity.opp_type.ilike(f'%{query}%')
            )
        )
    if opp_type:
        opps = opps.filter_by(opp_type=opp_type)
    if location and location != 'all':
        if location == 'remote':
            opps = opps.filter(Opportunity.location.ilike('%remote%') | Opportunity.location.ilike('%online%'))
        else:
            opps = opps.filter(Opportunity.location.ilike(f'%{location}%'))

    # FR-2.5 — Filter by deadline status: open now / closing within 7 days / closing within 30 days
    if deadline_status == 'closing_7':
        opps = opps.filter(Opportunity.deadline.isnot(None),
                            Opportunity.deadline <= date.today() + timedelta(days=7))
    elif deadline_status == 'closing_30':
        opps = opps.filter(Opportunity.deadline.isnot(None),
                            Opportunity.deadline <= date.today() + timedelta(days=30))
    elif deadline_status == 'open':
        opps = opps.filter(db.or_(Opportunity.deadline.is_(None),
                                   Opportunity.deadline > date.today() + timedelta(days=30)))

    result = [o.to_dict() for o in opps.all()]
    if not query:
        _opps_cache[cache_key] = (time.time(), result)
    return jsonify(result), 200


def invalidate_opps_cache():
    _opps_cache.clear()


@opps_bp.get('/recommended')
@jwt_required()
def recommended():
    """FR-3.1-3.3 — profile-based matching with relevance scoring.

    Score = keyword overlap with the user's interests/goals (weighted highest),
    + location match, + deadline urgency, + community rating.
    """
    user = User.query.get_or_404(int(get_jwt_identity()))
    keywords = [k.strip().lower() for k in
                ((user.interests or '') + ',' + (user.goals or '')).split(',') if k.strip()]
    location = (user.location or user.country or '').strip().lower()

    opps = Opportunity.query.filter_by(status='approved').filter(
        db.or_(Opportunity.deadline.is_(None), Opportunity.deadline >= date.today())
    ).all()

    scored = []
    for o in opps:
        haystack = f"{o.title} {o.opp_type} {o.desc or ''} {o.elig or ''}".lower()
        score = sum(3 for kw in keywords if kw in haystack)
        if location and o.location and location in o.location.lower():
            score += 2
        if o.deadline:
            days_left = (o.deadline - date.today()).days
            if days_left <= 7:
                score += 2
            elif days_left <= 30:
                score += 1
        score += o.avg_rating()
        scored.append((score, o))

    scored.sort(key=lambda pair: pair[0], reverse=True)
    top = [o.to_dict() for score, o in scored[:12] if score > 0] or [o.to_dict() for _, o in scored[:6]]
    return jsonify(top), 200


@opps_bp.get('/<int:opp_id>')
def get_opportunity(opp_id):
    opp = Opportunity.query.get_or_404(opp_id)
    opp.views = (opp.views or 0) + 1
    db.session.commit()
    data = opp.to_dict()
    data['review_list'] = [r.to_dict() for r in opp.reviews]
    return jsonify(data), 200


@opps_bp.put('/<int:opp_id>')
@jwt_required()
def edit_opportunity(opp_id):
    """FR-4.3 — organisations (owner) or admins may edit a listing."""
    opp = Opportunity.query.get_or_404(opp_id)
    user = User.query.get_or_404(int(get_jwt_identity()))
    same_org = opp.organisation and user_org(user.id) and user_org(user.id).id == opp.organisation.id
    if not (user.user_type == 'admin' or same_org):
        return jsonify({'error': 'Forbidden'}), 403

    data = request.get_json() or {}
    if data.get('title'):    opp.title = data['title']
    if data.get('type'):     opp.opp_type = data['type']
    if data.get('location'): opp.location = data['location']
    if data.get('elig'):     opp.elig = data['elig']
    if data.get('desc'):     opp.desc = data['desc']
    if data.get('url'):      opp.url = data['url']
    if data.get('deadline'):
        try:
            opp.deadline = date.fromisoformat(data['deadline'])
        except ValueError:
            return jsonify({'errors': ['Invalid deadline format.']}), 422

    # Content Moderation Safeguard (SRS §Safety Requirements) — edits go back to review
    if user.user_type != 'admin':
        opp.status = 'pending'
    db.session.commit()
    invalidate_opps_cache()
    return jsonify(opp.to_dict()), 200


@opps_bp.post('/<int:opp_id>/deactivate')
@jwt_required()
def deactivate_opportunity(opp_id):
    """FR-4.3 — remove from public catalogue without permanent deletion (BR-2 pattern)."""
    opp = Opportunity.query.get_or_404(opp_id)
    user = User.query.get_or_404(int(get_jwt_identity()))
    same_org = opp.organisation and user_org(user.id) and user_org(user.id).id == opp.organisation.id
    if not (user.user_type == 'admin' or same_org):
        return jsonify({'error': 'Forbidden'}), 403
    opp.status = 'inactive'
    db.session.commit()
    invalidate_opps_cache()
    return jsonify(opp.to_dict()), 200


@opps_bp.post('/<int:opp_id>/reactivate')
@jwt_required()
def reactivate_opportunity(opp_id):
    opp = Opportunity.query.get_or_404(opp_id)
    user = User.query.get_or_404(int(get_jwt_identity()))
    same_org = opp.organisation and user_org(user.id) and user_org(user.id).id == opp.organisation.id
    if not (user.user_type == 'admin' or same_org):
        return jsonify({'error': 'Forbidden'}), 403
    opp.status = 'pending'  # back through moderation before it's public again
    db.session.commit()
    invalidate_opps_cache()
    return jsonify(opp.to_dict()), 200


@opps_bp.post('/<int:opp_id>/report')
@jwt_required()
def report_opportunity(opp_id):
    """FR-5.3 — flag a listing as inaccurate, outdated, or inappropriate."""
    Opportunity.query.get_or_404(opp_id)
    data = request.get_json() or {}
    reason = (data.get('reason') or '').strip()
    if not reason:
        return jsonify({'errors': ['A reason is required.']}), 422
    report = Report(opportunity_id=opp_id, user_id=int(get_jwt_identity()), reason=reason[:300])
    db.session.add(report)
    db.session.commit()
    return jsonify(report.to_dict()), 201


@opps_bp.post('/')
@require_role('org', 'admin')
def create_opportunity():
    from ..models import Organisation
    # Accept multipart/form-data (with file), urlencoded forms, and plain JSON
    if request.content_type and ('multipart/form-data' in request.content_type
                                  or 'application/x-www-form-urlencoded' in request.content_type):
        data = request.form
    else:
        data = request.get_json(silent=True) or {}
    user_id = int(get_jwt_identity())

    errors = []
    if not data.get('title'):    errors.append('Title is required.')
    if not data.get('type'):     errors.append('Type is required.')
    if not data.get('location'): errors.append('Location is required.')
    if not data.get('deadline'): errors.append('Deadline is required.')
    if not data.get('elig'):     errors.append('Eligibility is required.')
    if not data.get('desc'):     errors.append('Description is required.')
    if errors:
        return jsonify({'errors': errors}), 422

    org = user_org(user_id)
    if not org or not org.is_approved:
        return jsonify({'error': 'No approved organisation found for this account.'}), 403

    try:
        deadline   = date.fromisoformat(data['deadline']) if data.get('deadline') else None
        event_date = date.fromisoformat(data['event_date']) if data.get('event_date') else None
    except ValueError as e:
        return jsonify({'error': f'Invalid date format: {e}'}), 422

    poster_url = None
    poster_file = request.files.get('poster_image')
    if poster_file and poster_file.filename:
        poster_url, err = _save_poster(poster_file)
        if err:
            return jsonify({'error': err}), 422

    opp = Opportunity(
        title=data['title'], org_name=org.name, org_id=org.id,
        opp_type=data['type'],
        location=data.get('location'), deadline=deadline,
        event_date=event_date,
        elig=data.get('elig'), desc=data.get('desc'),
        url=data.get('url', '#'), poster_image=poster_url,
        status='pending', submitted_by=user_id
    )
    db.session.add(opp)
    try:
        db.session.commit()
    except Exception as e:
        db.session.rollback()
        return jsonify({'error': f'Database error: {str(e)}'}), 500
    return jsonify(opp.to_dict()), 201


@opps_bp.post('/<int:opp_id>/reviews')
@jwt_required()
def add_review(opp_id):
    Opportunity.query.get_or_404(opp_id)
    data = request.get_json() or {}
    user_id = int(get_jwt_identity())

    # BR-3 — reviewer must have spent >= 30s on the detail page before submitting.
    # The client sends how long the page was open; this discourages drive-by/spam reviews.
    viewed_seconds = data.get('viewed_seconds', 0)
    try:
        viewed_seconds = float(viewed_seconds)
    except (TypeError, ValueError):
        viewed_seconds = 0
    if viewed_seconds < 30:
        return jsonify({'errors': ['Please spend at least 30 seconds viewing the opportunity before reviewing it.']}), 422

    # BR-4 — single rating per listing; a resubmission overwrites, not duplicates.
    review = Review.query.filter_by(opportunity_id=opp_id, user_id=user_id).first()
    if review:
        review.rating = data.get('rating', review.rating)
        review.text   = data.get('text', review.text)
    else:
        review = Review(
            opportunity_id=opp_id, user_id=user_id,
            rating=data.get('rating', 5), text=data.get('text', '')
        )
        db.session.add(review)
    db.session.commit()
    return jsonify(review.to_dict()), 201


# ── FR-5.4 Discussion Forum ───────────────────────────────────────────────────

@opps_bp.get('/<int:opp_id>/forum')
def list_forum(opp_id):
    Opportunity.query.get_or_404(opp_id)
    posts = ForumPost.query.filter_by(opportunity_id=opp_id).order_by(ForumPost.created_at.asc()).all()
    return jsonify([p.to_dict() for p in posts]), 200


@opps_bp.post('/<int:opp_id>/forum')
@jwt_required()
def add_forum_post(opp_id):
    Opportunity.query.get_or_404(opp_id)
    data = request.get_json() or {}
    text = (data.get('text') or '').strip()[:1000]
    if not text:
        return jsonify({'errors': ['A message is required.']}), 422
    post = ForumPost(
        opportunity_id=opp_id, user_id=int(get_jwt_identity()),
        parent_id=data.get('parent_id'), text=text
    )
    db.session.add(post)
    db.session.commit()
    return jsonify(post.to_dict()), 201


# ── FR-5.5 Peer Sharing ───────────────────────────────────────────────────────

@opps_bp.post('/<int:opp_id>/share')
@jwt_required()
def share_opportunity(opp_id):
    """Share a listing via a direct in-platform message to another user by email.
    (A plain shareable URL — /opportunity/<id> — is also always available client-side.)"""
    opp = Opportunity.query.get_or_404(opp_id)
    data = request.get_json() or {}
    to_email = (data.get('to_email') or '').strip().lower()
    recipient = User.query.filter_by(email=to_email).first()
    if not recipient:
        return jsonify({'errors': ['No CommunityLink user found with that email.']}), 404

    sender = User.query.get(int(get_jwt_identity()))
    notify(
        recipient,
        f'{sender.name} shared an opportunity with you: "{opp.title}"',
        type='share', link=f'/opportunity/{opp.id}',
        email_subject=f'{sender.name} shared a CommunityLink opportunity with you',
        email_body=f'{sender.name} thought you might be interested in "{opp.title}".\n'
                   f'View it here: {current_app.config.get("FRONTEND_URL","")}/?opportunity={opp.id}'
    )
    db.session.commit()
    return jsonify({'message': f'Shared with {recipient.name}.'}), 200


def notify_matching_users(opp):
    """FR-3.4 — New Match Notification. Called when a listing goes live (admin
    approval). Notifies community members whose interests/goals/location match."""
    if opp.match_notified:
        return
    keyword_pool = f"{opp.title} {opp.opp_type} {opp.desc or ''} {opp.elig or ''}".lower()
    users = User.query.filter_by(user_type='community').all()
    for u in users:
        keywords = [k.strip().lower() for k in
                    ((u.interests or '') + ',' + (u.goals or '')).split(',') if k.strip()]
        loc_match = bool(u.location and opp.location and u.location.lower() in opp.location.lower())
        if any(kw in keyword_pool for kw in keywords) or loc_match:
            notify(
                u, f'New opportunity matching your profile: "{opp.title}"',
                type='match', link=f'/opportunity/{opp.id}',
                email_subject='A new opportunity matches your CommunityLink profile',
                email_body=f'"{opp.title}" ({opp.opp_type}) was just published and matches your interests.\n'
                           f'Deadline: {opp.deadline.isoformat() if opp.deadline else "Rolling"}\n'
            )
    opp.match_notified = True


@opps_bp.post('/<int:opp_id>/bookmark')
@jwt_required()
def toggle_bookmark(opp_id):
    user_id = int(get_jwt_identity())
    opp = Opportunity.query.get_or_404(opp_id)
    existing = Bookmark.query.filter_by(user_id=user_id, opportunity_id=opp_id).first()
    if existing:
        db.session.delete(existing)
        opp.saves = max(0, (opp.saves or 0) - 1)
        db.session.commit()
        return jsonify({'bookmarked': False}), 200
    bm = Bookmark(user_id=user_id, opportunity_id=opp_id)
    db.session.add(bm)
    opp.saves = (opp.saves or 0) + 1
    db.session.commit()
    return jsonify({'bookmarked': True}), 201
