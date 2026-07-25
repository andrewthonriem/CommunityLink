"""
run.py — CommunityLink backend entry point.

Development:   python run.py
Production:    gunicorn -w 4 -b 0.0.0.0:5000 run:app
"""
import os
from dotenv import load_dotenv
load_dotenv()

from app import create_app
from app.extensions import db, bcrypt
from app.models import User  # noqa — registers models

app = create_app()


def seed_admin():
    admin_email    = os.getenv('ADMIN_EMAIL')
    admin_password = os.getenv('ADMIN_PASSWORD')
    admin_name     = os.getenv('ADMIN_NAME', 'Admin')

    if not admin_email or not admin_password:
        print('[CommunityLink] WARNING: ADMIN_EMAIL or ADMIN_PASSWORD not set in .env — skipping admin seed.')
        return
    with app.app_context():
        db.create_all()
        if not User.query.filter_by(email=admin_email.lower()).first():
            admin = User(
                name=admin_name,
                email=admin_email.lower(),
                password_hash=bcrypt.generate_password_hash(admin_password).decode(),
                country='South Sudan',
                user_type='admin',
                is_verified=True,
            )
            db.session.add(admin)
            db.session.commit()
            print(f'[CommunityLink] Admin seeded: {admin_email}')
        else:
            print(f'[CommunityLink] Admin exists: {admin_email}')


seed_admin()

if __name__ == '__main__':
    debug = os.getenv('FLASK_ENV', 'development') == 'development'
    app.run(debug=debug, host='127.0.0.1', port=5000)
