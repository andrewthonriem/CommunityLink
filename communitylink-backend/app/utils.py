import threading
from datetime import date
from functools import wraps
from flask import jsonify, current_app
from flask_jwt_extended import get_jwt_identity, verify_jwt_in_request
from flask_mail import Message
from .extensions import db, mail
from .models import User, Notification, AdminAuditLog, Organisation, OrgStaff


def require_role(*roles):
    def decorator(fn):
        @wraps(fn)
        def wrapper(*args, **kwargs):
            verify_jwt_in_request()
            user = User.query.get(int(get_jwt_identity()))
            if not user or user.user_type not in roles:
                return jsonify({'error': 'Forbidden'}), 403
            if user.is_suspended:
                return jsonify({'error': 'This account has been suspended.'}), 403
            return fn(*args, **kwargs)
        return wrapper
    return decorator


def age_from_dob(dob_str):
    if not dob_str:
        return 99
    dob = date.fromisoformat(dob_str)
    today = date.today()
    age = today.year - dob.year
    if today < date(today.year, dob.month, dob.day):
        age -= 1
    return age


# ── Email (SRS §3.4 Communications Interfaces) ──────────────────────────────
#
# In production this sends through Flask-Mail (configure MAIL_* in .env).
# In development — no SMTP creds configured — it prints the message to the
# console instead of failing, so verification/reset flows are fully testable
# without a real mail account. Swap in real SendGrid/SMTP creds later with no
# code changes required.

def send_mail(to, subject, body):
    if not current_app.config.get('MAIL_USERNAME'):
        print('\n' + '=' * 70)
        print(f'[DEV EMAIL]  To: {to}')
        print(f'[DEV EMAIL]  Subject: {subject}')
        print('-' * 70)
        print(body)
        print('=' * 70 + '\n')
        return True
    app = current_app._get_current_object()
    def _send():
        with app.app_context():
            try:
                msg = Message(subject, recipients=[to], body=body)
                mail.send(msg)
                print(f'[MAIL] Sent to {to}: {subject}')
            except Exception as exc:
                print(f'[MAIL ERROR] Failed to send to {to}: {exc}')
    threading.Thread(target=_send, daemon=True).start()
    return True


# ── In-platform notifications (FR-7.4) ───────────────────────────────────────

def notify(user, message, type='system', link=None, email_subject=None, email_body=None):
    """Create an in-platform Notification row, and optionally email the user
    if they haven't opted out (FR-7.3)."""
    n = Notification(user_id=user.id, message=message, type=type, link=link)
    db.session.add(n)
    if email_subject and getattr(user, 'notify_email', True):
        send_mail(user.email, email_subject, email_body or message)
    return n


# ── Organisation membership (FR-4.5 — up to 5 staff accounts per org) ────────

def user_org(user_id):
    """Return the Organisation this user owns, or belongs to as staff."""
    org = Organisation.query.filter_by(created_by=user_id).first()
    if org:
        return org
    staff_row = OrgStaff.query.filter_by(user_id=user_id).first()
    return staff_row.organisation if staff_row else None


# ── Admin audit logging (NFR-18) ─────────────────────────────────────────────

def audit(admin_id, action, target_type=None, target_id=None, details=None):
    log = AdminAuditLog(admin_id=admin_id, action=action, target_type=target_type,
                         target_id=target_id, details=details)
    db.session.add(log)
    return log
