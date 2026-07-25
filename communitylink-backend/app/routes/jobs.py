"""
jobs.py  — Proxy endpoint for JSearch (RapidAPI).
The frontend calls /api/jobs/search?q=...&page=1
"""
import os
import time
import requests
from flask import Blueprint, request, jsonify

jobs_bp = Blueprint('jobs', __name__)

JSEARCH_KEY  = os.getenv('JSEARCH_KEY')
JSEARCH_HOST = 'jsearch.p.rapidapi.com'
CACHE_TTL    = 300

_cache = {}


def normalise(j):
    city    = j.get('job_city') or ''
    country = j.get('job_country') or ''
    loc     = 'Remote' if j.get('job_is_remote') else ', '.join(filter(None, [city, country])) or 'See listing'
    salary  = None
    if j.get('job_min_salary') and j.get('job_max_salary'):
        cur    = j.get('job_salary_currency') or 'USD'
        period = j.get('job_salary_period') or 'yr'
        salary = f"{cur} {int(j['job_min_salary']):,}–{int(j['job_max_salary']):,} / {period}"
    desc = (j.get('job_description') or '').replace('\n', ' ').strip()[:500]
    exp  = j.get('job_required_experience') or {}
    elig = ('No experience required'
            if exp.get('no_experience_required')
            else (f"{round(exp['required_experience_in_months']/12)} yrs exp."
                  if exp.get('required_experience_in_months')
                  else 'See listing'))
    return {
        'id':            'jsr_' + str(j.get('job_id', '')),
        'source':        'jsearch',
        'title':         j.get('job_title')      or 'Untitled role',
        'org':           j.get('employer_name')  or 'Unknown employer',
        'type':          'Job',
        'location':      loc,
        'deadline':      (j.get('job_offer_expiration_datetime_utc') or '')[:10] or None,
        'url':           j.get('job_apply_link') or j.get('job_google_link') or '#',
        'desc':          desc,
        'elig':          elig,
        'salary':        salary,
        'employer_logo': j.get('employer_logo'),
        'isRemote':      bool(j.get('job_is_remote')),
        'rating':        0,
        'reviewCount':   0,
        'status':        'approved',
    }


@jobs_bp.get('/search')
def search():
    if not JSEARCH_KEY:
        return jsonify({'error': 'JSearch API key not configured.'}), 503
    q    = request.args.get('q') or 'jobs Africa'
    page = request.args.get('page', '1')
    cache_key = f'{q}|{page}'

    if cache_key in _cache:
        ts, cached_data = _cache[cache_key]
        if time.time() - ts < CACHE_TTL:
            return jsonify(cached_data), 200

    last_exc = None
    for attempt in range(2):  # one retry — JSearch occasionally times out transiently
        try:
            resp = requests.get(
                'https://jsearch.p.rapidapi.com/search-v2',
                params={'query': q, 'page': page, 'num_pages': '1', 'date_posted': 'all'},
                headers={'x-rapidapi-key': JSEARCH_KEY, 'x-rapidapi-host': JSEARCH_HOST},
                timeout=10
            )
            resp.raise_for_status()
            body = resp.json()
            data = body.get('data') or {}
            if isinstance(data, dict):
                data = data.get('jobs') or []
            if not isinstance(data, list):
                data = []
            result = [normalise(j) for j in data if isinstance(j, dict)]
            _cache[cache_key] = (time.time(), result)
            return jsonify(result), 200
        except Exception as exc:
            last_exc = exc

    if cache_key in _cache:
        return jsonify(_cache[cache_key][1]), 200
    return jsonify({'error': str(last_exc)}), 502
