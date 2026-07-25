import secrets
from datetime import datetime, timedelta
from .extensions import db


class User(db.Model):
    __tablename__ = 'users'
    id            = db.Column(db.Integer, primary_key=True)
    name          = db.Column(db.String(120), nullable=False)
    email         = db.Column(db.String(120), unique=True, nullable=False)
    password_hash = db.Column(db.String(256), nullable=False)
    country       = db.Column(db.String(80))
    dob           = db.Column(db.Date)
    user_type     = db.Column(db.String(20), default='community')  # community | org | admin

    # FR-1.3 — Login lockout (5 failed attempts / 10 min window)
    failed_login_attempts = db.Column(db.Integer, default=0)
    locked_until           = db.Column(db.DateTime, nullable=True)

    # FR-1.4 — Password recovery (1 hour expiry)
    reset_token         = db.Column(db.String(64), nullable=True)
    reset_token_expires = db.Column(db.DateTime, nullable=True)

    # FR-6.3 — Admin suspension (short of full deletion)
    is_suspended = db.Column(db.Boolean, default=False)

    # FR-7.3 — Notification preferences
    notify_email = db.Column(db.Boolean, default=True)

    created_at    = db.Column(db.DateTime, default=datetime.utcnow)

    # Profile fields (FR-1.5) — used by the recommendation engine (FR-3.1)
    bio           = db.Column(db.Text, nullable=True)
    location      = db.Column(db.String(120), nullable=True)
    interests     = db.Column(db.Text, nullable=True)   # comma-separated keywords
    goals         = db.Column(db.Text, nullable=True)
    profile_photo = db.Column(db.String(300), nullable=True)

    # Relationships
    organisation  = db.relationship('Organisation', backref='owner', uselist=False,
                                    foreign_keys='Organisation.created_by')
    bookmarks     = db.relationship('Bookmark',     backref='user', lazy=True,
                                    cascade='all, delete-orphan')
    reviews       = db.relationship('Review',       backref='user', lazy=True,
                                    cascade='all, delete-orphan')
    notifications = db.relationship('Notification', backref='user', lazy=True,
                                    cascade='all, delete-orphan')

    # ── Helpers ──────────────────────────────────────────────────────────
    def new_reset_token(self):
        self.reset_token = secrets.token_urlsafe(32)
        self.reset_token_expires = datetime.utcnow() + timedelta(hours=1)
        return self.reset_token

    def register_failed_login(self):
        """FR-1.3 — lock the account for 10 minutes after 5 failed attempts."""
        self.failed_login_attempts = (self.failed_login_attempts or 0) + 1
        if self.failed_login_attempts >= 5:
            self.locked_until = datetime.utcnow() + timedelta(minutes=10)

    def register_successful_login(self):
        self.failed_login_attempts = 0
        self.locked_until = None

    def is_locked(self):
        return bool(self.locked_until and self.locked_until > datetime.utcnow())

    def to_dict(self):
        return {
            'id':            self.id,
            'name':          self.name,
            'email':         self.email,
            'country':       self.country,
            'user_type':     self.user_type,
            'is_suspended':  self.is_suspended,
            'notify_email':  self.notify_email,
            'bio':           self.bio,
            'location':      self.location,
            'interests':     self.interests,
            'goals':         self.goals,
            'profile_photo': self.profile_photo,
            'created_at':    self.created_at.isoformat(),
        }


class Organisation(db.Model):
    __tablename__ = 'organisations'
    id            = db.Column(db.Integer, primary_key=True)
    name          = db.Column(db.String(200), nullable=False, unique=True)
    org_type      = db.Column(db.String(80),  nullable=False)
    country       = db.Column(db.String(80),  nullable=False)
    contact_email = db.Column(db.String(120))
    website       = db.Column(db.String(300))
    description   = db.Column(db.Text)
    is_approved   = db.Column(db.Boolean, default=False)
    is_rejected   = db.Column(db.Boolean, default=False)
    created_by    = db.Column(db.Integer, db.ForeignKey('users.id'), nullable=False)
    created_at    = db.Column(db.DateTime, default=datetime.utcnow)

    # Listings that belong to this org
    listings      = db.relationship('Opportunity', backref='organisation', lazy=True,
                                    cascade='all, delete-orphan',
                                    foreign_keys='Opportunity.org_id')
    # FR-4.5 — up to 5 staff accounts per organisation
    staff         = db.relationship('OrgStaff', backref='organisation', lazy=True,
                                    cascade='all, delete-orphan')

    def to_dict(self):
        return {
            'id':            self.id,
            'name':          self.name,
            'org_type':      self.org_type,
            'country':       self.country,
            'contact_email': self.contact_email,
            'website':       self.website,
            'description':   self.description,
            'is_approved':   self.is_approved,
            'is_rejected':   self.is_rejected,
            'created_by':    self.created_by,
            'created_at':    self.created_at.isoformat(),
        }


class OrgStaff(db.Model):
    """FR-4.5 — Multiple Staff Accounts. Links up to 5 User rows to an Organisation."""
    __tablename__ = 'org_staff'
    id         = db.Column(db.Integer, primary_key=True)
    org_id     = db.Column(db.Integer, db.ForeignKey('organisations.id'), nullable=False)
    user_id    = db.Column(db.Integer, db.ForeignKey('users.id'), nullable=False)
    created_at = db.Column(db.DateTime, default=datetime.utcnow)

    user = db.relationship('User')

    def to_dict(self):
        return {
            'id':         self.id,
            'org_id':     self.org_id,
            'user_id':    self.user_id,
            'name':       self.user.name if self.user else None,
            'email':      self.user.email if self.user else None,
            'created_at': self.created_at.isoformat(),
        }


class Opportunity(db.Model):
    __tablename__ = 'opportunities'
    id           = db.Column(db.Integer, primary_key=True)
    title        = db.Column(db.String(200), nullable=False)
    org_id       = db.Column(db.Integer, db.ForeignKey('organisations.id'), nullable=True)
    org_name     = db.Column(db.String(150), nullable=False)   # denormalised for quick reads
    opp_type     = db.Column(db.String(60),  nullable=False)
    location     = db.Column(db.String(120))
    deadline     = db.Column(db.Date)
    event_date   = db.Column(db.Date, nullable=True)
    elig         = db.Column(db.Text)
    desc         = db.Column(db.Text)
    url          = db.Column(db.String(300), default='#')
    poster_image = db.Column(db.String(300), nullable=True)
    status       = db.Column(db.String(20),  default='pending')  # pending|approved|rejected|inactive
    submitted_by = db.Column(db.Integer, db.ForeignKey('users.id'), nullable=True)
    views        = db.Column(db.Integer, default=0)
    saves        = db.Column(db.Integer, default=0)
    # FR-3.4 — guard against re-notifying users every time the recommender re-scores
    match_notified = db.Column(db.Boolean, default=False)
    created_at   = db.Column(db.DateTime, default=datetime.utcnow)

    reviews      = db.relationship('Review',   backref='opportunity', lazy=True,
                                   cascade='all, delete-orphan')
    bookmarks    = db.relationship('Bookmark', backref='opportunity', lazy=True,
                                   cascade='all, delete-orphan')
    # FR-5.4 — Discussion Forum
    forum_posts  = db.relationship('ForumPost', backref='opportunity', lazy=True,
                                   cascade='all, delete-orphan')

    def avg_rating(self):
        if not self.reviews:
            return 0
        return round(sum(r.rating for r in self.reviews) / len(self.reviews), 1)

    def to_dict(self):
        return {
            'id':           self.id,
            'title':        self.title,
            'org':          self.org_name,
            'org_id':       self.org_id,
            'type':         self.opp_type,
            'location':     self.location,
            'deadline':     self.deadline.isoformat() if self.deadline else None,
            'event_date':   self.event_date.isoformat() if self.event_date else None,
            'elig':         self.elig,
            'desc':         self.desc,
            'url':          self.url,
            'poster_image': self.poster_image,
            'status':       self.status,
            'rating':       self.avg_rating(),
            'reviewCount':  len(self.reviews),
            'views':        self.views,
            'saves':        self.saves,
            'created_at':   self.created_at.isoformat(),
        }


class Review(db.Model):
    __tablename__ = 'reviews'
    id             = db.Column(db.Integer, primary_key=True)
    opportunity_id = db.Column(db.Integer, db.ForeignKey('opportunities.id'), nullable=False)
    user_id        = db.Column(db.Integer, db.ForeignKey('users.id'),        nullable=False)
    rating         = db.Column(db.Integer, default=5)
    text           = db.Column(db.Text)
    created_at     = db.Column(db.DateTime, default=datetime.utcnow)

    def to_dict(self):
        return {
            'id':             self.id,
            'opportunity_id': self.opportunity_id,
            'user_id':        self.user_id,
            'who':            self.user.name if self.user else 'Anonymous',
            'rating':         self.rating,
            'text':           self.text,
            'created_at':     self.created_at.isoformat(),
        }


class Bookmark(db.Model):
    __tablename__ = 'bookmarks'
    id             = db.Column(db.Integer, primary_key=True)
    user_id        = db.Column(db.Integer, db.ForeignKey('users.id'),        nullable=False)
    opportunity_id = db.Column(db.Integer, db.ForeignKey('opportunities.id'), nullable=False)
    # FR-7.1 — set True once the 7-day deadline reminder has fired, so it isn't repeated
    reminder_sent  = db.Column(db.Boolean, default=False)
    created_at     = db.Column(db.DateTime, default=datetime.utcnow)

    def to_dict(self):
        return {
            'id':             self.id,
            'opportunity_id': self.opportunity_id,
            'created_at':     self.created_at.isoformat(),
        }


class Report(db.Model):
    __tablename__ = 'reports'
    id             = db.Column(db.Integer, primary_key=True)
    opportunity_id = db.Column(db.Integer, db.ForeignKey('opportunities.id'), nullable=False)
    user_id        = db.Column(db.Integer, db.ForeignKey('users.id'),        nullable=False)
    reason         = db.Column(db.String(300), nullable=False)
    status         = db.Column(db.String(20), default='open')  # open | resolved | dismissed
    created_at     = db.Column(db.DateTime, default=datetime.utcnow)

    opportunity    = db.relationship('Opportunity', backref=db.backref('reports', cascade='all, delete-orphan'))
    user           = db.relationship('User')

    def to_dict(self):
        return {
            'id':                self.id,
            'opportunity_id':    self.opportunity_id,
            'opportunity_title': self.opportunity.title if self.opportunity else None,
            'user_id':           self.user_id,
            'reason':            self.reason,
            'status':            self.status,
            'created_at':        self.created_at.isoformat(),
        }


class ForumPost(db.Model):
    """FR-5.4 — Discussion Forum. A flat/threaded comment on an opportunity listing."""
    __tablename__ = 'forum_posts'
    id             = db.Column(db.Integer, primary_key=True)
    opportunity_id = db.Column(db.Integer, db.ForeignKey('opportunities.id'), nullable=False)
    user_id        = db.Column(db.Integer, db.ForeignKey('users.id'), nullable=False)
    parent_id      = db.Column(db.Integer, db.ForeignKey('forum_posts.id'), nullable=True)
    text           = db.Column(db.String(1000), nullable=False)
    created_at     = db.Column(db.DateTime, default=datetime.utcnow)

    user = db.relationship('User')

    def to_dict(self):
        return {
            'id':             self.id,
            'opportunity_id': self.opportunity_id,
            'user_id':        self.user_id,
            'who':            self.user.name if self.user else 'Anonymous',
            'parent_id':      self.parent_id,
            'text':           self.text,
            'created_at':     self.created_at.isoformat(),
        }


class Notification(db.Model):
    __tablename__ = 'notifications'
    id         = db.Column(db.Integer, primary_key=True)
    user_id    = db.Column(db.Integer, db.ForeignKey('users.id'), nullable=False)
    message    = db.Column(db.Text, nullable=False)
    # type helps the frontend pick an icon: match | deadline | approval | moderation | forum | broadcast | system
    type       = db.Column(db.String(30), default='system')
    link       = db.Column(db.String(300), nullable=True)
    is_read    = db.Column(db.Boolean, default=False)
    created_at = db.Column(db.DateTime, default=datetime.utcnow)

    def to_dict(self):
        return {
            'id':         self.id,
            'message':    self.message,
            'type':       self.type,
            'link':       self.link,
            'is_read':    self.is_read,
            'created_at': self.created_at.isoformat(),
        }


class AdminAuditLog(db.Model):
    """NFR-18 — logs every administrator action with timestamp and user ID."""
    __tablename__ = 'admin_audit_logs'
    id          = db.Column(db.Integer, primary_key=True)
    admin_id    = db.Column(db.Integer, db.ForeignKey('users.id'), nullable=False)
    action      = db.Column(db.String(80), nullable=False)   # e.g. 'approve_org', 'suspend_user'
    target_type = db.Column(db.String(40), nullable=True)    # e.g. 'organisation', 'user', 'opportunity'
    target_id   = db.Column(db.Integer, nullable=True)
    details     = db.Column(db.String(500), nullable=True)
    created_at  = db.Column(db.DateTime, default=datetime.utcnow)

    admin = db.relationship('User')

    def to_dict(self):
        return {
            'id':          self.id,
            'admin_id':    self.admin_id,
            'admin_name':  self.admin.name if self.admin else None,
            'action':      self.action,
            'target_type': self.target_type,
            'target_id':   self.target_id,
            'details':     self.details,
            'created_at':  self.created_at.isoformat(),
        }
