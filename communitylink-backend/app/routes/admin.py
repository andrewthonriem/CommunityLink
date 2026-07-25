from flask import Blueprint, jsonify, request
from flask_jwt_extended import get_jwt_identity
from ..extensions import db
from ..models import Opportunity, Organisation, User, Review, Report, AdminAuditLog, OrgStaff
from ..utils import require_role, notify, audit
from .opportunities import invalidate_opps_cache, notify_matching_users

admin_bp = Blueprint('admin', __name__)


def _org_recipients(org):
    """All users who should hear about an org-level event: the owner + staff (FR-4.5)."""
    people = [org.owner] if org.owner else []
    people += [s.user for s in org.staff if s.user]
    return [p for p in people if p]


# ── Stats (FR-6.4) ───────────────────────────────────────────────────────────

@admin_bp.get('/stats')
@require_role('admin')
def stats():
    return jsonify({
        'total_users':       User.query.count(),
        'active_orgs':       Organisation.query.filter_by(is_approved=True).count(),
        'live_listings':     Opportunity.query.filter_by(status='approved').count(),
        'pending_approvals': (
            Organisation.query.filter_by(is_approved=False, is_rejected=False).count() +
            Opportunity.query.filter_by(status='pending').count()
        ),
        'open_reports': Report.query.filter_by(status='open').count(),
        'suspended_users': User.query.filter_by(is_suspended=True).count(),
    }), 200


# ── Organisation approvals (FR-6.1) ──────────────────────────────────────────

@admin_bp.get('/orgs/pending')
@require_role('admin')
def pending_orgs():
    orgs = Organisation.query.filter_by(is_approved=False, is_rejected=False).all()
    return jsonify([o.to_dict() for o in orgs]), 200


@admin_bp.post('/orgs/<int:org_id>/approve')
@require_role('admin')
def approve_org(org_id):
    org = Organisation.query.get_or_404(org_id)
    org.is_approved = True
    org.is_rejected = False
    admin_id = int(get_jwt_identity())
    audit(admin_id, 'approve_org', 'organisation', org.id, org.name)
    for person in _org_recipients(org):
        notify(person, f'Your organisation "{org.name}" has been approved. You can now post listings.',
               type='approval', link='/org-portal',
               email_subject='CommunityLink: your organisation was approved',
               email_body=f'Good news — "{org.name}" has been approved and can now publish opportunities.')
    db.session.commit()
    return jsonify(org.to_dict()), 200


@admin_bp.post('/orgs/<int:org_id>/reject')
@require_role('admin')
def reject_org(org_id):
    org = Organisation.query.get_or_404(org_id)
    org.is_approved = False
    org.is_rejected = True
    data = request.get_json(silent=True) or {}
    feedback = (data.get('feedback') or '').strip()
    admin_id = int(get_jwt_identity())
    audit(admin_id, 'reject_org', 'organisation', org.id, feedback or org.name)
    for person in _org_recipients(org):
        msg = f'Your organisation "{org.name}" registration was not approved.'
        if feedback:
            msg += f' Feedback: {feedback}'
        notify(person, msg, type='approval',
               email_subject='CommunityLink: organisation registration update',
               email_body=msg)
    db.session.commit()
    return jsonify(org.to_dict()), 200


# ── Listing approvals (FR-6.1 / FR-3.4) ──────────────────────────────────────

@admin_bp.get('/listings/pending')
@require_role('admin')
def pending_listings():
    listings = Opportunity.query.filter_by(status='pending').all()
    return jsonify([o.to_dict() for o in listings]), 200


@admin_bp.post('/listings/<int:opp_id>/approve')
@require_role('admin')
def approve_listing(opp_id):
    opp = Opportunity.query.get_or_404(opp_id)
    opp.status = 'approved'
    admin_id = int(get_jwt_identity())
    audit(admin_id, 'approve_listing', 'opportunity', opp.id, opp.title)

    if opp.organisation:
        for person in _org_recipients(opp.organisation):
            notify(person, f'Your listing "{opp.title}" is now live on CommunityLink.',
                   type='approval', link=f'/opportunity/{opp.id}',
                   email_subject='CommunityLink: your listing is live',
                   email_body=f'"{opp.title}" has been approved and published to the public catalogue.')

    # FR-3.4 — notify community members whose profile matches this new listing
    notify_matching_users(opp)

    db.session.commit()
    invalidate_opps_cache()
    return jsonify(opp.to_dict()), 200


@admin_bp.post('/listings/<int:opp_id>/reject')
@require_role('admin')
def reject_listing(opp_id):
    opp = Opportunity.query.get_or_404(opp_id)
    opp.status = 'rejected'
    data = request.get_json(silent=True) or {}
    feedback = (data.get('feedback') or '').strip()
    admin_id = int(get_jwt_identity())
    audit(admin_id, 'reject_listing', 'opportunity', opp.id, feedback or opp.title)

    if opp.organisation:
        for person in _org_recipients(opp.organisation):
            msg = f'Your listing "{opp.title}" was not approved.'
            if feedback:
                msg += f' Feedback: {feedback}'
            notify(person, msg, type='approval',
                   email_subject='CommunityLink: listing update',
                   email_body=msg)

    db.session.commit()
    invalidate_opps_cache()
    return jsonify(opp.to_dict()), 200


# ── Flagged reviews (FR-6.2) ──────────────────────────────────────────────────

@admin_bp.get('/reviews/flagged')
@require_role('admin')
def flagged_reviews():
    reviews = Review.query.all()
    return jsonify([r.to_dict() for r in reviews]), 200


@admin_bp.delete('/reviews/<int:review_id>')
@require_role('admin')
def delete_review(review_id):
    review = Review.query.get_or_404(review_id)
    admin_id = int(get_jwt_identity())
    audit(admin_id, 'delete_review', 'review', review.id)
    db.session.delete(review)
    db.session.commit()
    return jsonify({'deleted': review_id}), 200


# ── Reported listings (FR-5.3 / FR-6.2) ───────────────────────────────────────

@admin_bp.get('/reports')
@require_role('admin')
def list_reports():
    reports = Report.query.filter_by(status='open').order_by(Report.created_at.desc()).all()
    return jsonify([r.to_dict() for r in reports]), 200


@admin_bp.post('/reports/<int:report_id>/resolve')
@require_role('admin')
def resolve_report(report_id):
    report = Report.query.get_or_404(report_id)
    report.status = 'resolved'
    audit(int(get_jwt_identity()), 'resolve_report', 'report', report.id)
    db.session.commit()
    return jsonify(report.to_dict()), 200


@admin_bp.post('/reports/<int:report_id>/dismiss')
@require_role('admin')
def dismiss_report(report_id):
    report = Report.query.get_or_404(report_id)
    report.status = 'dismissed'
    audit(int(get_jwt_identity()), 'dismiss_report', 'report', report.id)
    db.session.commit()
    return jsonify(report.to_dict()), 200


# ── Users (FR-6.3) ────────────────────────────────────────────────────────────

@admin_bp.get('/users')
@require_role('admin')
def list_users():
    users = User.query.all()
    return jsonify([u.to_dict() for u in users]), 200


@admin_bp.post('/users/<int:user_id>/suspend')
@require_role('admin')
def suspend_user(user_id):
    user = User.query.get_or_404(user_id)
    if user.user_type == 'admin':
        return jsonify({'error': 'Admins cannot be suspended.'}), 400
    user.is_suspended = True
    admin_id = int(get_jwt_identity())
    audit(admin_id, 'suspend_user', 'user', user.id, user.email)
    db.session.commit()
    return jsonify(user.to_dict()), 200


@admin_bp.post('/users/<int:user_id>/unsuspend')
@require_role('admin')
def unsuspend_user(user_id):
    user = User.query.get_or_404(user_id)
    user.is_suspended = False
    admin_id = int(get_jwt_identity())
    audit(admin_id, 'unsuspend_user', 'user', user.id, user.email)
    db.session.commit()
    return jsonify(user.to_dict()), 200


@admin_bp.delete('/users/<int:user_id>')
@require_role('admin')
def delete_user(user_id):
    """FR-6.3 — delete accounts on request (also fulfils BR-6 / GDPR erasure)."""
    user = User.query.get_or_404(user_id)
    if user.user_type == 'admin':
        return jsonify({'error': 'Admins cannot be deleted from this panel.'}), 400
    admin_id = int(get_jwt_identity())
    audit(admin_id, 'delete_user', 'user', user.id, user.email)
    db.session.delete(user)
    db.session.commit()
    return jsonify({'deleted': user_id}), 200


# ── Broadcast notifications (FR-6.5) ──────────────────────────────────────────

@admin_bp.post('/broadcast')
@require_role('admin')
def broadcast():
    data = request.get_json() or {}
    message = (data.get('message') or '').strip()
    segment = data.get('segment', 'all')       # all | country | user_type
    value   = (data.get('value') or '').strip()

    if not message:
        return jsonify({'errors': ['A message is required.']}), 422

    query = User.query
    if segment == 'country' and value:
        query = query.filter(User.country.ilike(value))
    elif segment == 'user_type' and value in ('community', 'org', 'admin'):
        query = query.filter_by(user_type=value)

    recipients = query.all()
    for u in recipients:
        notify(u, message, type='broadcast',
               email_subject='CommunityLink announcement',
               email_body=message)

    admin_id = int(get_jwt_identity())
    audit(admin_id, 'broadcast', 'user', None,
          f'segment={segment} value={value} recipients={len(recipients)}')
    db.session.commit()
    return jsonify({'message': f'Broadcast sent to {len(recipients)} user(s).'}), 200


# ── Audit log (NFR-18) ────────────────────────────────────────────────────────

@admin_bp.get('/audit-logs')
@require_role('admin')
def audit_logs():
    logs = AdminAuditLog.query.order_by(AdminAuditLog.created_at.desc()).limit(200).all()
    return jsonify([l.to_dict() for l in logs]), 200


# ── Export summary (NFR-19 — CSV-ready JSON) ──────────────────────────────────

@admin_bp.get('/export')
@require_role('admin')
def export_summary():
    return jsonify({
        'total_users':   User.query.count(),
        'active_orgs':   Organisation.query.filter_by(is_approved=True).count(),
        'live_listings': Opportunity.query.filter_by(status='approved').count(),
        'pending':       Opportunity.query.filter_by(status='pending').count(),
        'rejected':      Opportunity.query.filter_by(status='rejected').count(),
    }), 200
