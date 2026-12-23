"""Turn an intent check into an action: answer the thread (with the product or without it), or skip.

Usage: python3 -I decide.py check.json thread.json venues.json [record.json] --now 2026-12-14T10:00:00Z [--again] [--out decision.json]

check.json   the intent-check output (the model's JSON)
thread.json  {"id", "venue", "community", "created_at", "url", "pasted", "replies": [{"author", "text"}]} (more fields are ignored)
             replies: a community bot (AutoModerator) that asks makers to be open about their product is read here.
             pasted: true = the owner pasted this post in the chat. The seen check, the age limit and the daily caps
             do not apply, and a post that is not a buyer thread gets help mode instead of a skip.
             On Reddit and Facebook the community (subreddit or group) is part of the venue key.
venues.json  the play's venue table, with its caps and the owner's choices (listen.owner): `max_age_days` lets
             buyer posts older than the site's own limit get an answer, up to OWNER_MAX_AGE_DAYS, while no reply
             answered them well (check.json `covered: answered`)
record.json  optional: {"seen": [thread ids],
                        "post_venues": ["reddit", "x"],        venues where a connected account can post; missing = all
                        "answers": [{"venue_key": "reddit:r/saas", "at": "2026-11-02T…", "mode": "product" | "help", "text": "…", "url": "…"}]}
             An answer with `dropped` (its draft was skipped or came too late) counts only once it has a url.
--again      decide a thread a second time, when answer_publication.py refused to save its answer: the seen check does
             not apply, every other rule does

Every rule is here, in order. The first rule that matches decides. The model does not decide the action.
"""
import json
import re
import sys
from datetime import datetime, timedelta, timezone

PRIORITY_NOW_HOURS = 2
OWNER_MAX_AGE_DAYS = 15   # the oldest post the owner can ask OMA to answer
GROUP_VENUES = ('reddit', 'facebook')
UNREAD = 'this group has no row in venues.json, so nobody read its rules: answer without the product'


def ts(s):
    return datetime.fromisoformat(s.replace('Z', '+00:00')).astimezone(timezone.utc)


def iso(d):
    return d.strftime('%Y-%m-%dT%H:%MZ')


def venue_key(thread):
    if thread['venue'] in GROUP_VENUES:
        return thread['venue'] + ':' + (thread.get('community') or '').strip().lower().removeprefix(thread['venue'] + ':')
    return thread['venue']


def rule_for(venues, key, venue):
    v = venues['venues']
    row = key if key in v else next((k for k in v if k.lower() == key.lower()), None)
    if row:
        return row, v[row]
    if key.startswith('facebook:') and key != 'facebook:':   # a group whose rules nobody read counts as banned
        return 'facebook', dict(v.get('facebook', venues['default']), promotion='banned', unread=UNREAD)
    if venue in v:
        return venue, v[venue]
    return 'default', venues['default']


DISCLOSE_ASK = re.compile(r"(transparent|disclose|disclosure|affiliat|self[- ]promot|your own (product|tool|app)|own product)", re.I)


# A community's saved rule note that asks makers to say a product is theirs.
NOTE_DISCLOSE = re.compile(r"(disclos|affiliation|upfront|transparent|your (connection|involvement)|indicate your|say the tie|say (that )?you (built|made|work))", re.I)


def _rule_asks_disclosure(rule):
    """The community's rules ask makers to say the product is theirs: `tie: top`, or the saved note says so."""
    return rule.get('tie') == 'top' or bool(NOTE_DISCLOSE.search(rule.get('note') or ''))


def _site(key):
    return (key or '').split(':')[0]


def _asks_disclosure(thread):
    """A community bot (AutoModerator) in the thread asks makers to be open about their own product."""
    return any((r.get('author') or '').lower() == 'automoderator' and DISCLOSE_ASK.search(r.get('text') or '')
               for r in thread.get('replies') or [])


def decide(check, thread, venues, record, now):
    key = venue_key(thread)
    rkey, rule = rule_for(venues, key, thread['venue'])
    d = venues['default']
    caps = venues.get('caps', {})
    pasted = bool(thread.get('pasted'))
    created = ts(thread['created_at']) if thread.get('created_at') else now
    age_h = round((now - created).total_seconds() / 3600, 1)
    site_age = rule.get('max_age_hours', d['max_age_hours'])
    owner = (venues.get('listen') or {}).get('owner') or {}
    try:
        owner_days = min(max(int(owner.get('max_age_days') or 0), 0), OWNER_MAX_AGE_DAYS)
    except (TypeError, ValueError):
        owner_days = 0
    max_age = max(site_age, owner_days * 24)
    late = age_h > site_age
    out = {'thread': thread.get('id'), 'url': thread.get('url'), 'venue_key': key, 'rule_used': rkey,
           'promotion': rule['promotion'], 'link': rule['link'], 'aim_chars': rule.get('aim_chars', d['aim_chars']),
           'max_chars': rule.get('max_chars', d['max_chars']), 'rows': rule.get('rows', []), 'venue_note': rule.get('note', ''),
           'age_hours': age_h, 'deadline': iso(created + timedelta(hours=max_age)),
           'intent': check.get('intent'), 'ask': check.get('ask'), 'injection': bool(check.get('injection'))}
    if pasted:
        out['pasted'] = True
    if late and not pasted:
        out['late'] = True   # past the site's own limit, inside the owner's: the answer reads as late
    # a dropped draft (skipped, or too late) was never posted; its url says the owner posted it after all
    answers = [a for a in record.get('answers', []) if a.get('url') or not a.get('dropped')]
    # the owner may allow one playful aside that the product is theirs (listen.owner.tie: light); default none
    owner_tie = 'light' if owner.get('tie') == 'light' else 'none'

    def skip(reason):
        out.update(action='skip', reason=reason, mode=None, tie=None, priority=None)
        return out

    def answer(mode, reason):
        out.update(action='answer', mode=mode, reason=reason, tie=(('clear' if rule.get('own') else 'top' if rule.get('tie') == 'top' else owner_tie) if mode == 'product' else 'none'),
                   priority='now' if (check.get('intent') == 'buyer_now' and age_h <= PRIORITY_NOW_HOURS) else 'today')
        return out

    if not pasted and thread.get('id') in set(record.get('seen', [])):
        return skip('seen before')
    buyer = check.get('intent') in ('buyer_now', 'researching')
    if not buyer and not pasted:
        return skip('not buying: %s' % (check.get('not_buying') or 'no reason given'))
    if 'post_venues' in record and thread['venue'] not in record['post_venues']:
        return skip('no connected account can post on %s' % thread['venue'])
    if not pasted and age_h > max_age:
        return skip('too old: %.0f hours (limit %d)' % (age_h, max_age))
    if check.get('covered') == 'founder':
        return skip('this account already answered')
    if check.get('covered') == 'brand_named':
        return skip('a reply already names the brand')
    if late and not pasted and check.get('covered') == 'answered':
        return skip('older than %d hours and the replies already answered it' % site_age)
    day = now - timedelta(days=1)
    today = [a for a in answers if ts(a['at']) >= day]
    if not pasted and len(today) >= caps.get('answers_per_day', 5):
        return skip('daily cap reached: %d answers in 24 hours' % len(today))
    if not pasted and sum(1 for a in today if a.get('venue_key') == key) >= caps.get('answers_per_community_per_day', 2):
        return skip('daily cap for %s reached' % key)
    gap = (caps.get('min_gap_hours') or {}).get(thread['venue'])
    if gap and not pasted:
        taken = [ts(a['at']) for a in answers if _site(a.get('venue_key')) == thread['venue']]
        slot = max(taken) + timedelta(hours=gap) if taken else now
        if slot > now:
            if slot > created + timedelta(hours=max_age):
                return skip('next free slot on %s is %s, after the thread goes cold (%d hours between answers)'
                            % (thread['venue'], iso(slot), gap))
            out['not_before'] = iso(slot)

    if not buyer:
        return answer('help', 'the owner pasted this post, but it is not a buyer thread (%s): answer without the product'
                      % (check.get('not_buying') or 'no reason given'))
    if check.get('asker_bans_vendors'):
        return answer('help', 'the asker asks for no vendors: answer without the product')
    site = thread['venue']
    if site in caps.get('removed_pause_sites', ['reddit']):
        pause = now - timedelta(days=caps.get('removed_pause_days', 3))
        if any(a.get('removed_by') == 'site' and _site(a.get('venue_key')) == site and ts(a.get('removed_at') or a['at']) >= pause
               for a in answers):
            return answer('help', '%s removed one of this account\'s answers in the last %d days: answer without the product'
                          % (site, caps.get('removed_pause_days', 3)))
    per_day = (caps.get('product_per_site_per_day') or {}).get(site)
    if per_day is not None and sum(1 for a in today if _site(a.get('venue_key')) == site and a.get('mode') == 'product') >= per_day:
        return answer('help', 'product limit on %s reached: %d a day; answer without the product' % (site, per_day))
    if _rule_asks_disclosure(rule) and not rule.get('own'):
        if owner_tie == 'none':
            return answer('help', 'this community\'s rules ask makers to say the product is theirs, and the owner chose not to: '
                                  'answer without the product')
        rule = dict(rule, tie='top')
    if _asks_disclosure(thread):
        return answer('help', 'the community\'s bot asks makers to say the product is theirs: answer without the product')
    if rule['promotion'] == 'banned':
        return answer('help', rule.get('unread') or 'this community removes answers that name your own product (%s): answer without it' % ', '.join(rule.get('rows', [])))
    if rule['promotion'] == 'limited' and rule.get('limit'):
        lim = rule['limit']
        since = now - timedelta(days=lim['days'])
        used = sorted(ts(a['at']) for a in answers if a.get('venue_key') == key and a.get('mode') == 'product' and ts(a['at']) >= since)
        if len(used) >= lim['mentions']:
            nxt = used[len(used) - lim['mentions']] + timedelta(days=lim['days'])
            return answer('help', 'product limit reached here: %d in %d days; next on %s' % (lim['mentions'], lim['days'], nxt.date()))
    window = now - timedelta(days=caps.get('share_window_days', 30))
    recent = [a for a in answers if a.get('venue_key') == key and ts(a['at']) >= window]
    prod = sum(1 for a in recent if a.get('mode') == 'product')
    if len(recent) >= caps.get('share_min_answers', 3) and (prod + 1) / (len(recent) + 1) > caps.get('product_share', 0.33):
        return answer('help', 'product share here would pass %d%%: answer without it' % round(100 * caps.get('product_share', 0.33)))
    return answer('product', 'buyer thread, %s' % ('product answers allowed' if rule['promotion'] == 'allowed' else
                                                   'within the limit' if rule['promotion'] == 'limited' else
                                                   'no community rule found'))


def main(argv):
    import argparse
    ap = argparse.ArgumentParser(description='Turn an intent check into an action.')
    ap.add_argument('check'); ap.add_argument('thread'); ap.add_argument('venues'); ap.add_argument('record', nargs='?')
    ap.add_argument('--now', required=True); ap.add_argument('--out'); ap.add_argument('--again', action='store_true')
    a = ap.parse_args(argv)
    check, thread, venues = (json.load(open(f)) for f in (a.check, a.thread, a.venues))
    record = json.load(open(a.record)) if a.record else {}
    if a.again:
        record['seen'] = []
    res = decide(check, thread, venues, record, ts(a.now))
    text = json.dumps(res, indent=1)
    if a.out:
        open(a.out, 'w').write(text + '\n')
    print(text)
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
