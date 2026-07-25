from flask import Blueprint, jsonify
from flask_jwt_extended import get_jwt_identity
from ..models import Bookmark, Opportunity
from ..utils import require_role

community_bp = Blueprint('community', __name__)


@community_bp.get('/bookmarks')
@require_role('community', 'org', 'admin')
def get_bookmarks():
    user_id = int(get_jwt_identity())
    bms = Bookmark.query.filter_by(user_id=user_id).all()
    opps = [Opportunity.query.get(b.opportunity_id) for b in bms]
    return jsonify([o.to_dict() for o in opps if o]), 200
