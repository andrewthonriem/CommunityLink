"""
seed.py - Creates the admin account and initial DB tables.
Run once: python seed.py
Safe to re-run - skips if admin already exists.
"""
import os
import sys
from dotenv import load_dotenv

sys.path.insert(0, os.path.dirname(__file__))
load_dotenv(os.path.join(os.path.dirname(__file__), '.env'))

from app import create_app
from app.extensions import db, bcrypt
from app.models import User

ADMIN_EMAIL    = os.getenv('ADMIN_EMAIL')
ADMIN_PASSWORD = os.getenv('ADMIN_PASSWORD')
ADMIN_NAME     = os.getenv('ADMIN_NAME', 'Admin')

app = create_app('config.DevelopmentConfig')

with app.app_context():
    db.create_all()
    print('[OK] Database tables created.')

    if not ADMIN_EMAIL or not ADMIN_PASSWORD:
        print('[WARN] ADMIN_EMAIL or ADMIN_PASSWORD not set in .env - skipping admin seed.')
    else:
        existing = User.query.filter_by(email=ADMIN_EMAIL.lower()).first()
        if existing:
            print(f'[OK] Admin already exists: {existing.email}')
        else:
            admin = User(
                name          = ADMIN_NAME,
                email         = ADMIN_EMAIL.lower(),
                password_hash = bcrypt.generate_password_hash(ADMIN_PASSWORD).decode('utf-8'),
                country       = 'South Sudan',
                user_type     = 'admin',
                is_verified   = True,
            )
            db.session.add(admin)
            db.session.commit()
            print(f'[OK] Admin account created: {ADMIN_EMAIL}')

    print('\nDone. Backend is ready.')
