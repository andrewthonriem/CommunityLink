import os
from datetime import timedelta
from dotenv import load_dotenv

load_dotenv()

BASE_DIR = os.path.abspath(os.path.dirname(__file__))


def _resolve_sqlite_uri(env_var, default_filename):
    """Build a SQLite URI that doesn't depend on the process's working directory.

    A relative `sqlite:///instance/dev.db` in .env resolves against whatever
    directory the app happens to be launched from, so the same project can
    silently open a different (empty) db file each run. Anchor relative
    paths to BASE_DIR so the same file is used no matter how run.py is started.
    """
    raw = os.getenv(env_var, '').strip()
    if not raw:
        return f"sqlite:///{os.path.join(BASE_DIR, 'instance', default_filename)}"
    prefix = 'sqlite:///'
    if raw.startswith(prefix) and not raw.startswith('sqlite:////'):
        rel_path = raw[len(prefix):]
        if not os.path.isabs(rel_path):
            return f"sqlite:///{os.path.join(BASE_DIR, rel_path)}"
    return raw


class Config:
    SECRET_KEY                     = os.getenv('SECRET_KEY', 'cl-dev-secret-change-in-prod')
    JWT_SECRET_KEY                 = os.getenv('JWT_SECRET_KEY', 'cl-jwt-secret-change-in-prod')
    JWT_ACCESS_TOKEN_EXPIRES       = timedelta(days=7)
    SQLALCHEMY_TRACK_MODIFICATIONS = False
    MAIL_SERVER                    = os.getenv('MAIL_SERVER', 'smtp.gmail.com')
    MAIL_PORT                      = int(os.getenv('MAIL_PORT', 587))
    MAIL_USE_TLS                   = True
    MAIL_USERNAME                  = os.getenv('MAIL_USERNAME', '')
    MAIL_PASSWORD                  = os.getenv('MAIL_PASSWORD', '')
    MAIL_DEFAULT_SENDER            = os.getenv('MAIL_DEFAULT_SENDER', 'noreply@communitylink.org')
    FRONTEND_ORIGIN                = os.getenv('FRONTEND_ORIGIN', '*')
    FRONTEND_URL                   = os.getenv('FRONTEND_URL', 'http://127.0.0.1:5000')
    SCHEDULER_ENABLED              = os.getenv('SCHEDULER_ENABLED', 'true').lower() == 'true'
    UPLOAD_FOLDER                  = os.path.join(BASE_DIR, 'uploads')
    MAX_CONTENT_LENGTH             = 5 * 1024 * 1024  # 5 MB


class DevelopmentConfig(Config):
    DEBUG = True
    SQLALCHEMY_DATABASE_URI = _resolve_sqlite_uri('DATABASE_URL', 'dev.db')


class ProductionConfig(Config):
    DEBUG = False
    SQLALCHEMY_DATABASE_URI = _resolve_sqlite_uri('DATABASE_URL', 'prod.db')


class TestingConfig(Config):
    TESTING = True
    SQLALCHEMY_DATABASE_URI = 'sqlite:///:memory:'
    JWT_ACCESS_TOKEN_EXPIRES = timedelta(minutes=5)


config_by_name = {
    'development': DevelopmentConfig,
    'production':  ProductionConfig,
    'testing':     TestingConfig,
    'default':     DevelopmentConfig,
}
