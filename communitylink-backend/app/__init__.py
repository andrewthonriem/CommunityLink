import os
from flask import Flask, jsonify, send_from_directory
from flask_cors import CORS
from .extensions import db, bcrypt, jwt, mail, migrate
from .routes.auth          import auth_bp
from .routes.opportunities import opps_bp
from .routes.organizations import orgs_bp
from .routes.admin         import admin_bp
from .routes.community     import community_bp
from .routes.notifications import notif_bp
from .routes.jobs          import jobs_bp


def create_app(config_object=None):
    if config_object is None:
        env = os.getenv('FLASK_ENV', 'development')
        config_object = f'config.{"ProductionConfig" if env == "production" else "DevelopmentConfig"}'

    app = Flask(__name__)
    app.config.from_object(config_object)

    # Allow all origins in dev; tighten in production via FRONTEND_ORIGIN env var
    origins = app.config.get('FRONTEND_ORIGIN', '*')
    CORS(app, resources={r'/api/*': {
        'origins': origins.split(',') if ',' in str(origins) else origins,
        'methods': ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
        'allow_headers': ['Content-Type', 'Authorization'],
        'supports_credentials': True,
    }})

    db.init_app(app)
    bcrypt.init_app(app)
    jwt.init_app(app)
    mail.init_app(app)
    migrate.init_app(app, db)

    app.register_blueprint(auth_bp,      url_prefix='/api/auth')
    app.register_blueprint(opps_bp,      url_prefix='/api/opportunities')
    app.register_blueprint(orgs_bp,      url_prefix='/api/organizations')
    app.register_blueprint(admin_bp,     url_prefix='/api/admin')
    app.register_blueprint(community_bp, url_prefix='/api/community')
    app.register_blueprint(notif_bp,     url_prefix='/api/notifications')
    app.register_blueprint(jobs_bp,      url_prefix='/api/jobs')

    @app.get('/api/health')
    def health():
        return jsonify({'status': 'ok', 'service': 'CommunityLink API'}), 200

    uploads_dir = os.path.join(os.path.dirname(app.root_path), 'communitylink-backend', 'uploads')

    @app.get('/uploads/<path:filename>')
    def uploaded_file(filename):
        return send_from_directory(app.config['UPLOAD_FOLDER'], filename)

    frontend = os.path.dirname(os.path.dirname(app.root_path))

    @app.get('/')
    def index():
        return send_from_directory(frontend, 'user.html')

    @app.get('/<path:filename>')
    def static_files(filename):
        filepath = os.path.join(frontend, filename)
        if not os.path.isfile(filepath):
            return jsonify({'error': 'Not found'}), 404
        return send_from_directory(frontend, filename)

    # Ensure directories required by SQLite and uploads exist
    os.makedirs(os.path.join(app.root_path, '..', 'instance'), exist_ok=True)
    os.makedirs(app.config['UPLOAD_FOLDER'], exist_ok=True)

    # Create tables on first run
    with app.app_context():
        db.create_all()

    # FR-7.1 / FR-7.2 — background jobs (deadline reminders, weekly digest).
    # Skip in the Werkzeug reloader's watcher process so jobs don't run twice in dev.
    if not app.debug or os.environ.get('WERKZEUG_RUN_MAIN') == 'true':
        from .scheduler import init_scheduler
        init_scheduler(app)

    return app
