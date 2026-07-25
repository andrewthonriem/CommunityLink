"""
scheduler.py — Background jobs for the notification system (SRS §3.4:
"Notification delivery is asynchronous and processed using scheduled
background tasks handled by the Flask backend.")

FR-7.1 Deadline Reminder — daily job, notifies users who bookmarked an
        opportunity that closes within 7 days (once per bookmark).
FR-7.2 New Listing Alert  — weekly digest of newly-approved opportunities
        that match each community member's profile.
"""
from datetime import date, timedelta, datetime
from apscheduler.schedulers.background import BackgroundScheduler


def _run_deadline_reminders(app):
    from .extensions import db
    from .models import Bookmark, Opportunity, User
    from .utils import notify

    with app.app_context():
        cutoff = date.today() + timedelta(days=7)
        due = (Bookmark.query
               .join(Opportunity, Bookmark.opportunity_id == Opportunity.id)
               .filter(Bookmark.reminder_sent.is_(False))
               .filter(Opportunity.deadline.isnot(None))
               .filter(Opportunity.deadline <= cutoff)
               .filter(Opportunity.deadline >= date.today())
               .filter(Opportunity.status == 'approved')
               .all())
        for bm in due:
            user = User.query.get(bm.user_id)
            opp = Opportunity.query.get(bm.opportunity_id)
            if not user or not opp:
                continue
            notify(
                user, f'Reminder: "{opp.title}" closes on {opp.deadline.isoformat()}.',
                type='deadline', link=f'/opportunity/{opp.id}',
                email_subject=f'Deadline approaching: {opp.title}',
                email_body=f'"{opp.title}" that you bookmarked closes on {opp.deadline.isoformat()}. '
                           f'Apply soon if you haven\'t already.'
            )
            bm.reminder_sent = True
        if due:
            db.session.commit()
        print(f'[scheduler] deadline reminders: {len(due)} sent at {datetime.utcnow().isoformat()}')


def _run_weekly_digest(app):
    from .extensions import db
    from .models import Opportunity, User
    from .utils import notify

    with app.app_context():
        since = datetime.utcnow() - timedelta(days=7)
        fresh = Opportunity.query.filter(
            Opportunity.status == 'approved',
            Opportunity.created_at >= since,
        ).all()
        if not fresh:
            print('[scheduler] weekly digest: no new listings this week')
            return

        users = User.query.filter_by(user_type='community').all()
        sent = 0
        for u in users:
            keywords = [k.strip().lower() for k in
                        ((u.interests or '') + ',' + (u.goals or '')).split(',') if k.strip()]
            matches = [
                o for o in fresh
                if any(kw in f'{o.title} {o.opp_type} {o.desc or ""}'.lower() for kw in keywords)
            ]
            if not matches:
                continue
            titles = '; '.join(o.title for o in matches[:5])
            notify(
                u, f'{len(matches)} new opportunity(ies) matching your profile this week: {titles}',
                type='match', link='/dashboard',
                email_subject='Your weekly CommunityLink digest',
                email_body='New opportunities matching your interests:\n' +
                           '\n'.join(f'- {o.title} ({o.opp_type})' for o in matches)
            )
            sent += 1
        db.session.commit()
        print(f'[scheduler] weekly digest: sent to {sent} user(s)')


def init_scheduler(app):
    if not app.config.get('SCHEDULER_ENABLED', True):
        return None
    if app.config.get('TESTING'):
        return None

    scheduler = BackgroundScheduler(daemon=True)
    scheduler.add_job(lambda: _run_deadline_reminders(app), 'interval', hours=24,
                       id='deadline_reminders', next_run_time=datetime.utcnow() + timedelta(minutes=2))
    scheduler.add_job(lambda: _run_weekly_digest(app), 'interval', weeks=1,
                       id='weekly_digest')
    scheduler.start()
    app.extensions['scheduler'] = scheduler
    return scheduler
