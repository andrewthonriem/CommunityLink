from flask import Blueprint, jsonify
from flask_jwt_extended import get_jwt_identity
from ..extensions import db
from ..models import Notification
from ..utils import require_role

notif_bp = Blueprint('notifications', __name__)


@notif_bp.get('/')
@require_role('community', 'org', 'admin')
def get_notifications():
    user_id = int(get_jwt_identity())
    notifs = Notification.query.filter_by(user_id=user_id).order_by(Notification.created_at.desc()).limit(100).all()
    return jsonify([n.to_dict() for n in notifs]), 200


@notif_bp.get('/unread-count')
@require_role('community', 'org', 'admin')
def unread_count():
    """FR-7.4 — powers the numeric badge on the notification bell."""
    user_id = int(get_jwt_identity())
    count = Notification.query.filter_by(user_id=user_id, is_read=False).count()
    return jsonify({'unread': count}), 200


@notif_bp.post('/<int:notif_id>/read')
@require_role('community', 'org', 'admin')
def mark_read(notif_id):
    notif = Notification.query.get_or_404(notif_id)
    notif.is_read = True
    db.session.commit()
    return jsonify(notif.to_dict()), 200


@notif_bp.post('/read-all')
@require_role('community', 'org', 'admin')
def mark_all_read():
    user_id = int(get_jwt_identity())
    Notification.query.filter_by(user_id=user_id, is_read=False).update({'is_read': True})
    db.session.commit()
    return jsonify({'message': 'All notifications marked as read.'}), 200
