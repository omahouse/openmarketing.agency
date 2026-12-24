"""Exercise browser-delivered directory accounts and the trusted inbox reader without network access."""

from base64 import urlsafe_b64encode
from pathlib import Path
from time import time

import pytest

from hermes_cli.oma_campaigns import directory_mail_policy as web_policy, directory_web as web

EMAIL = "listings@demo.example"


class Gmail:
    def __init__(self, messages=()):
        self.messages = list(messages)
        self.queries = []

    def mailbox(self, address, account_id=None):
        assert address == EMAIL
        return "ca-pinned"

    def fetch_messages(self, account_id, address, query, *, limit=10):
        assert account_id == "ca-pinned" and address == EMAIL
        self.queries.append(query)
        return self.messages

    def _execute(self, slug, arguments, *, account=None):
        assert slug == "GMAIL_GET_ATTACHMENT" and account == "ca-pinned"
        return {"file": {"s3url": "https://files.composio.dev/attachment.png"}}


def _message(body, *, sender="Dodo <no-reply@mail.dodopayments.com>", dmarc="mail.dodopayments.com",
             subject="Confirm your email", received=None, auth=True, parts=(), results=None):
    received = int(time()) if received is None else received
    return {
        "messageId": "18c0ffee",
        "internalDate": str(received * 1000),
        "payload": {
            "mimeType": "text/html",
            "headers": [{"name": name, "value": value} for name, value in {
                "From": sender, "To": EMAIL, "Subject": subject,
                "Authentication-Results": results or f"mx.google.com; dmarc={'pass' if auth else 'fail'} header.from={dmarc}",
            }.items()],
            "body": {"data": urlsafe_b64encode(body.encode()).decode().rstrip("=")},
            "parts": list(parts),
        },
    }


def test_account_is_created_once_and_kept_private(tmp_path):
    gmail = Gmail()
    first = web.directory_account(tmp_path, "dodopayments-com", EMAIL, gmail=gmail)
    again = web.directory_account(tmp_path, "dodopayments-com", "LISTINGS@demo.example".lower(), gmail=gmail)
    assert first["created"] and not again["created"] and first["password"] == again["password"]
    assert len(first["password"]) == 20 and first["submission_url"].startswith("https://")
    store = tmp_path / "oma" / "directory-submissions" / "web-accounts.json"
    assert store.stat().st_mode & 0o077 == 0
    assert web.record_account(tmp_path, "dodopayments-com", EMAIL, "confirmed")["state"] == "confirmed"
    with pytest.raises(ValueError, match="dedicated route"):
        web.directory_account(tmp_path, "nowfound", EMAIL, gmail=gmail)
    assert web.web_directory("f6s-com") is None


def test_inbox_returns_link_and_code_only_from_the_authenticated_directory(tmp_path):
    since = int(time()) - 60
    gmail = Gmail([
        _message('<a href="https://index.dodopayments.com/auth/confirm?token=spoofed">x</a>', auth=False),
        _message('<a href="https://evil.example/confirm?token=abc">x</a> Your code is 999999',
                 sender="Dodo <no-reply@evil.example>", dmarc="evil.example"),
        _message('Your verification code: 482913. Or <a href="https://index.dodopayments.com/auth/confirm?token=good1234">'
                 'confirm</a>. <a href="https://dodopayments.com/unsubscribe?u=1">unsubscribe</a>'),
    ])
    result = web.directory_inbox(tmp_path, "dodopayments-com", EMAIL, since, gmail=gmail)
    assert result["found"] and result["code"] == "482913"
    assert result["links"] == ["https://index.dodopayments.com/auth/confirm?token=good1234"]
    assert "from:dodopayments.com" in gmail.queries[0] and f"after:{since}" in gmail.queries[0]

    old = Gmail([_message("Your code is 123456", received=since - 10)])
    assert web.directory_inbox(tmp_path, "dodopayments-com", EMAIL, since, gmail=old)["found"] is False
    with pytest.raises(ValueError, match="last 7 days"):
        web.directory_inbox(tmp_path, "dodopayments-com", EMAIL, 0, gmail=gmail)


def test_mail_naming_the_directory_from_another_domain_is_reported_not_opened(tmp_path):
    since = int(time()) - 60
    at = int(time())
    # The directory mails from its parent brand: it names the directory, but its domain isn't the directory's.
    parent = _message('Confirm your account at SaaS AI Tools: <a href="https://saasgems.com/confirm?k=1">Confirm</a> '
                      "Your code is 551122", sender="SaaS AI Tools <hello@saasgems.com>", dmarc="saasgems.com",
                      received=at)
    gmail = Gmail([parent])
    result = web.directory_inbox(tmp_path, "saasaitools-com", EMAIL, since, gmail=gmail)
    assert result["found"] is False and result["mismatch"] == [{"from": "hello@saasgems.com", "received_at": at,
                                                                 "why": web.OTHER_SENDER}]
    assert "saasgems.com/confirm" not in str(result) and "551122" not in str(result), "never its link or code"
    assert "from:saasaitools.com" in gmail.queries[0]
    assert gmail.queries[1] == f'{{"SaaS AI Tools" saasaitools.com}} to:"{EMAIL}" after:{since}'
    # Mail that doesn't name the directory, or that came before the step, is not about it.
    unrelated = _message("Your code is 551122", sender="Shop <hi@shop.example>", dmarc="shop.example")
    early = _message("SaaS AI Tools: your code is 551122", sender="SaaS AI Tools <hello@saasgems.com>",
                     dmarc="saasgems.com", received=since - 10)
    result = web.directory_inbox(tmp_path, "saasaitools-com", EMAIL, since, gmail=Gmail([unrelated, early]))
    assert result["found"] is False and "mismatch" not in result
    # Trusted mail still wins, and a sender failing its check on the directory's own domain is reported too.
    own = _message('SaaS AI Tools <a href="https://saasaitools.com/confirm?k=2">Confirm</a>',
                   sender="SaaS AI Tools <hi@saasaitools.com>", dmarc="saasaitools.com")
    assert web.directory_inbox(tmp_path, "saasaitools-com", EMAIL, since, gmail=Gmail([parent, own]))["links"] \
        == ["https://saasaitools.com/confirm?k=2"]
    spoofed = _message('SaaS AI Tools <a href="https://saasaitools.com/confirm?k=3">Confirm</a>',
                       sender="SaaS AI Tools <hi@saasaitools.com>", dmarc="saasaitools.com", auth=False, received=at)
    assert web.directory_inbox(tmp_path, "saasaitools-com", EMAIL, since, gmail=Gmail([spoofed]))["mismatch"] \
        == [{"from": "hi@saasaitools.com", "received_at": at, "why": web.FAKE}]
    # So is a look-alike, however well its own domain signs the mail.
    alike = _message('SaaS AI Tools <a href="https://saasaitools-mail.com/confirm?k=6">Confirm</a>', received=at,
                     sender="SaaS AI Tools <hi@saasaitools-mail.com>", dmarc="saasaitools-mail.com")
    assert web.directory_inbox(tmp_path, "saasaitools-com", EMAIL, since, gmail=Gmail([alike]))["mismatch"] \
        == [{"from": "hi@saasaitools-mail.com", "received_at": at, "why": web.FAKE}]


CONFIRM = ('Welcome to SaaS AI Tools. <a href="https://saasaitools.com/confirm?k=4">Confirm email</a> Your code is 551122 '
           '<a href="https://saasaitools.com/reset?k=5">Reset password</a>')
OWN = "SaaS AI Tools <hi@saasaitools.com>"
# What Gmail writes when the site's mail service signs the mail with its own name only.
BY_SERVICE = "mx.google.com; dkim=pass header.i=@sendgrid.net header.s=s1; spf=pass smtp.mailfrom=b@sendgrid.net"


def _policy(dmarc=None, senders=("sendgrid.net",)):
    return lambda sender, domain: web_policy.MailPolicy(dmarc, frozenset(senders))


def test_a_directorys_own_signature_counts_when_it_publishes_no_policy(tmp_path):
    since = int(time()) - 60
    read = lambda results: web.directory_inbox(tmp_path, "saasaitools-com", EMAIL, since, gmail=Gmail(
        [_message(CONFIRM, sender=OWN, results=results)]), policy=_policy())
    signed = "mx.google.com; dkim=pass header.i=@saasaitools.com header.s=k1; spf=pass smtp.mailfrom=b@sendgrid.net"
    assert "https://saasaitools.com/confirm?k=4" in read(signed)["links"]
    # A policy result always wins, and neither a look-alike's signature, a failed one, nor one whose signer wrote the
    # directory's name into its own quoted address is the directory's.
    for refused in (signed + "; dmarc=fail header.from=saasaitools.com", signed.replace("@saasaitools", "@saasaitools-mail"),
                    signed.replace("dkim=pass", "dkim=fail"),
                    'mx.google.com; dkim=pass header.i="x header.d=saasaitools.com "@evil.example header.s=k1'):
        assert read(refused)["found"] is False


@pytest.mark.parametrize("change, why", [
    ({}, None),
    ({"policy": _policy("none")}, None),
    # The directory asks to refuse such mail: nobody can have it opened.
    ({"policy": _policy("quarantine")}, "fake"),
    ({"policy": _policy("reject")}, "fake"),
    ({"results": "mx.google.com; dkim=fail header.i=@sendgrid.net; dmarc=fail header.from=saasaitools.com"}, "fake"),
    # Its DNS doesn't name that service or can't be read, or this isn't the mail the sign-up asked for: the owner decides.
    ({"policy": _policy(senders=("mailgun.org",))}, "unsure"),
    ({"policy": lambda sender, domain: None}, "unsure"),
    ({"results": BY_SERVICE.replace("sendgrid.net", "unknown-mailer.example")}, "unsure"),
    ({"subject": "Reset your password"}, "unsure"),
    ({"subject": "Your weekly digest"}, "unsure"),
    ({"late": 16 * 60}, "unsure"),
    ({"state": "confirmed"}, "unsure"),
])
def test_a_sign_ups_own_confirmation_mail_opens_without_the_directorys_signature(tmp_path, monkeypatch, change, why):
    start = int(time()) - 3600
    monkeypatch.setattr(web, "time", lambda: start)
    web.directory_account(tmp_path, "saasaitools-com", EMAIL, gmail=Gmail())
    web.record_account(tmp_path, "saasaitools-com", EMAIL, change.get("state", "registered"))
    at = start + change.get("late", 60)
    monkeypatch.setattr(web, "time", lambda: at + 5)
    mail = _message(CONFIRM, sender=OWN, results=change.get("results", BY_SERVICE), received=at,
                    subject=change.get("subject", "Confirm your email address"))
    result = web.directory_inbox(tmp_path, "saasaitools-com", EMAIL, start, gmail=Gmail([mail]),
                                 policy=change.get("policy", _policy()))
    if why is None:  # Its confirmation link only: never its code or its reset link.
        assert result["links"] == ["https://saasaitools.com/confirm?k=4"] and result["code"] is None
    else:
        assert result["found"] is False and result["mismatch"][0]["why"] == why
        assert "confirm?k=4" not in str(result) and "551122" not in str(result)


def test_only_the_mail_the_owner_says_is_real_is_opened(tmp_path):
    at = int(time()) - 600
    real = {"sender": "SaaS AI Tools <hello@saasgems.com>", "dmarc": "saasgems.com"}
    asked = _message('SaaS AI Tools: <a href="https://saasgems.com/confirm?k=1">Confirm</a>', received=at, **real)
    other = _message('SaaS AI Tools: <a href="https://elsewhere.example/confirm?k=9">Confirm</a>', received=at + 60,
                     sender="SaaS AI Tools <hi@elsewhere.example>", dmarc="elsewhere.example")
    read = lambda since, *mails: web.directory_inbox(tmp_path, "saasaitools-com", EMAIL, since, gmail=Gmail(mails))
    assert read(at - 60, asked)["mismatch"]
    question = web.mail_question(tmp_path, "saasaitools-com", EMAIL)
    assert question == {"from": "hello@saasgems.com", "received_at": at, "why": web.OTHER_SENDER, "inbox": EMAIL}
    web.answer_mail(tmp_path, "saasaitools-com", EMAIL, question, "open")
    # The next run started after that mail came, and still gets it, but no other mail.
    result = read(at + 300, other, asked)
    assert result["owner_approved"] and result["links"] == ["https://saasgems.com/confirm?k=1"]
    unproven = _message('SaaS AI Tools: <a href="https://saasgems.com/confirm?k=2">Confirm</a>', received=at + 90,
                        auth=False, **real)
    assert read(at + 60, other, unproven)["found"] is False
    # Nobody can have a fake opened; the owner can still confirm the account themselves.
    fake = {**question, "why": web.FAKE}
    with pytest.raises(ValueError, match="can't open this mail"):
        web.answer_mail(tmp_path, "saasaitools-com", EMAIL, fake, "open")
    web.directory_account(tmp_path, "saasaitools-com", EMAIL, gmail=Gmail())
    web.answer_mail(tmp_path, "saasaitools-com", EMAIL, fake, "confirmed")
    with web._locked_accounts(tmp_path) as accounts:
        assert accounts[f"saasaitools-com:{EMAIL}"]["confirmed_at"]
    assert web.mail_question(tmp_path, "saasaitools-com", EMAIL) is None


def test_the_owner_gets_a_link_to_the_mail_only_when_gmail_can_open_that_one_mail(tmp_path):
    at = int(time()) - 60
    settings = {"host": "imap.gmail.com", "port": 993, "username": "owner@demo.example"}
    link = lambda account: (f"https://mail.google.com/mail/?authuser={account}%40demo.example"
                            "#search/in%3Aanywhere+rfc822msgid%3Aa%2Bb%2F1%3D%40mail.saasgems.com")

    def kept(message_id, **extra):
        mail = {**_message("Confirm your account at SaaS AI Tools", sender="Sam <hello@saasgems.com>",
                           dmarc="saasgems.com", received=at), **extra}
        mail["payload"]["headers"].append({"name": "Message-ID", "value": message_id})
        result = web.directory_inbox(tmp_path, "saasaitools-com", EMAIL, at - 60, gmail=Gmail([mail]))
        assert "mail.google.com" not in str(result) and "inbox" not in result["mismatch"][0], "for the owner only"
        question = web.mail_question(tmp_path, "saasaitools-com", EMAIL)
        assert question["inbox"] == EMAIL
        return question.get("link")

    assert kept("<a+b/1=@mail.saasgems.com>") == link("listings")
    assert kept("<a+b/1=@mail.saasgems.com>", _imap=settings) == link("owner"), "Gmail read over IMAP"
    # Another mail host has no such link, and a Message-ID that could widen the search is not used.
    assert kept("<a+b/1=@mail.saasgems.com>", _imap={**settings, "host": "imap.demo.example"}) is None
    assert kept("<a@b.example> OR from:bank.example") is None and kept("") is None


def test_the_mail_policy_is_read_from_the_directorys_dns():
    import httpx2

    records = {"_dmarc.toolhub.example": ['"v=DMARC1; p=none; sp=reject"'],
               "toolhub.example": ['"google-site-verification=x"', '"v=spf1 include:sendgrid.net -include:bad.example" " ~all"']}

    def answer(request):
        if request.url.host == "cloudflare-dns.com":
            return httpx2.Response(503)
        name = request.url.params["name"]
        return httpx2.Response(200, json={"Status": 0 if name in records else 3, "Answer": [
            {"type": 16, "data": data} for data in records.get(name, [])]})

    client = httpx2.Client(transport=httpx2.MockTransport(answer))
    policy = web_policy.mail_policy("toolhub.example", "toolhub.example", client=client)
    assert (policy.dmarc, policy.senders) == ("none", {"sendgrid.net"})
    assert web_policy.mail_policy("mail.toolhub.example", "toolhub.example", client=client).dmarc == "reject"
    assert web_policy.mail_policy("other.example", "other.example", client=client) == web_policy.MailPolicy(None, frozenset())
    down = httpx2.Client(transport=httpx2.MockTransport(lambda request: httpx2.Response(503)))
    assert web_policy.mail_policy("toolhub.example", "toolhub.example", client=down) is None


def test_code_extraction_ignores_words_and_ambiguity():
    assert web._code("Enter 123456 is your verification code") == "123456"
    assert web._code("Please CONFIRM your account") is None
    assert web._code("Your code is 111111 or code 222222") is None


def test_tracking_links_are_followed_to_the_directory_without_opening_it(tmp_path):
    since = int(time()) - 60
    body = ('<a href="https://u123.ct.sendgrid.net/ls/click?upn=abc">Confirm my email</a>'
            '<a href="https://u123.ct.sendgrid.net/ls/click?upn=unsub">Unsubscribe</a>')
    resolved = []

    def resolve(url, domains):
        resolved.append(url)
        return "https://index.dodopayments.com/verify/abc123" if "upn=abc" in url else None

    result = web.directory_inbox(tmp_path, "dodopayments-com", EMAIL, since, gmail=Gmail([_message(body)]), resolve=resolve)
    assert result["links"] == ["https://index.dodopayments.com/verify/abc123"]
    assert resolved == ["https://u123.ct.sendgrid.net/ls/click?upn=abc"]


def test_form_tool_mail_is_trusted_only_when_it_names_the_directory(tmp_path):
    since = int(time()) - 60
    tally = {"sender": "Tally <notifications@tally.so>", "dmarc": "tally.so"}
    other = _message("Your verification code is 111222", **tally)
    named = _message("Index by Dodo Payments: your verification code is 333444", **tally)
    assert web.directory_inbox(tmp_path, "dodopayments-com", EMAIL, since, gmail=Gmail([other]))["found"] is False
    assert web.directory_inbox(tmp_path, "dodopayments-com", EMAIL, since, gmail=Gmail([named]))["code"] == "333444"


def test_a_firebase_sign_in_confirmation_is_read_from_the_sites_own_project(tmp_path):
    since = int(time()) - 60
    link = "https://dodopayments.firebaseapp.com/__/auth/action?mode=verifyEmail&oobCode=good1&lang=en"
    # Firebase's real headers: signed with firebaseapp.com's DKIM key, no DMARC result for the project host.
    signed = ("mx.google.com;       dkim=pass header.i=@firebaseapp.com header.s=20260707 header.b=QWf85gPx;       "
              "spf=pass (google.com: domain of 3b7@firebaseapp.bounces.google.com designates 209.85.220.69 as "
              "permitted sender) smtp.mailfrom=3B7@firebaseapp.bounces.google.com")
    firebase = {"sender": "noreply@dodopayments.firebaseapp.com", "results": signed,
                "subject": "Verify your email for Index by Dodo Payments"}
    page = f"Follow this link to verify your email address. <a href='{link}'>{link}</a>"
    gmail = Gmail([_message(page, **firebase)])
    result = web.directory_inbox(tmp_path, "dodopayments-com", EMAIL, since, gmail=gmail)
    assert result["found"] and result["links"] == [link]
    assert "from:firebaseapp.com" in gmail.queries[0]
    # Another site's project is not this directory's, unless its mail names the directory.
    other = "https://shopkit.firebaseapp.com/__/auth/action?mode=verifyEmail&oobCode=evil"
    stranger = {**firebase, "sender": "noreply@shopkit.firebaseapp.com", "subject": "Verify your email"}
    assert web.directory_inbox(tmp_path, "dodopayments-com", EMAIL, since,
                               gmail=Gmail([_message(f"<a href='{other}'>{other}</a>", **stranger)]))["found"] is False
    # Claiming the project's address without the service's own signature is not trusted.
    for results in (signed.replace("@firebaseapp.com", "@evil.example", 1), signed.replace("dkim=pass", "dkim=fail")):
        forged = Gmail([_message(page, **{**firebase, "results": results})])
        assert web.directory_inbox(tmp_path, "dodopayments-com", EMAIL, since, gmail=forged)["found"] is False


def test_a_result_hidden_in_the_senders_own_address_is_not_a_result(tmp_path):
    since = int(time()) - 60
    page = "Your login code is 908172."
    hidden = '"x dmarc=pass header.from=dodopayments.com"@evil.example'
    results = (f"mx.google.com; spf=pass (google.com: domain of {hidden} designates 192.0.2.1 as permitted sender) "
               f"smtp.mailfrom={hidden}; dmarc=fail (p=NONE) header.from=dodopayments.com")
    forged = Gmail([_message(page, sender="Dodo <no-reply@dodopayments.com>", results=results)])
    assert web.directory_inbox(tmp_path, "dodopayments-com", EMAIL, since, gmail=forged)["found"] is False
    genuine = Gmail([_message(page, sender="Dodo <no-reply@dodopayments.com>",
                              results="mx.google.com; dmarc=pass (p=NONE sp=NONE dis=NONE) header.from=dodopayments.com")])
    assert web.directory_inbox(tmp_path, "dodopayments-com", EMAIL, since, gmail=genuine)["code"] == "908172"


def test_mail_to_a_longer_address_is_not_the_listing_inbox(tmp_path):
    message = _message("Your login code is 908172.")
    to = next(header for header in message["payload"]["headers"] if header["name"] == "To")
    for value, found in ((f"other-{EMAIL}", False), (f"{EMAIL}.evil.example", False), (f"Listings <{EMAIL.upper()}>", True)):
        to["value"] = value
        result = web.directory_inbox(tmp_path, "dodopayments-com", EMAIL, int(time()) - 60, gmail=Gmail([message]))
        assert result["found"] is found, value


PASS = "dmarc=pass header.from=dodopayments.com"
DELIVERED = "from mail.sender.example (mail.sender.example [192.0.2.1]) by {} with ESMTPS id 1; Mon, 1 Jan 2024 00:00:00 +0000"


@pytest.mark.parametrize(("host", "stamps", "received", "extra", "found"), [
    # The receiving server's own name: the IMAP host's domain, a known alias, or the server that delivered the mail.
    ("imap.example.net", [f"mx.example.net; {PASS}"], [], {}, True),
    ("imap.fastmail.com", [f"mx6.messagingengine.com; {PASS}"], [], {}, True),
    ("imap.gmail.com", [f"mx.google.com; {PASS}"], ["2002:a05:7300:8c1e:b0:2a4:5d1c:1f0a"], {}, True),
    ("imap.gmail.com", [f"mx.evil.example; {PASS}"], ["2002:a05:7300:8c1e:b0:2a4:5d1c:1f0a"], {}, False),
    ("imappro.zoho.com", [f"mx.zohomail.com; {PASS}"], [], {}, True),
    ("mail.shop.example", [f"cp7.hosting.example; {PASS}"], ["cp7.hosting.example"], {}, True),
    ("outlook.office365.com", [f"spf=pass smtp.mailfrom=dodopayments.com; {PASS}"], [], {}, True),
    ("imap.example.net", [f"stamp.elsewhere.example; {PASS}"], [], {"authserv_id": "stamp.elsewhere.example"}, True),
    # A result the sender wrote, on a server that adds none or adds its own on top.
    ("imap.example.net", [f"mx.google.com; {PASS}"], ["mx.example.net"], {}, False),
    ("imap.example.net", [f"mx.evil.example; {PASS}"], ["mx.example.net", "mx.evil.example"], {}, False),
    ("imap.example.net", ["mx.example.net; dmarc=fail header.from=dodopayments.com", f"mx.example.net; {PASS}"], [], {}, False),
    ("imap.example.net", [PASS], ["mx.example.net"], {}, False),
    ("imap.example.net", [f"mx.example.net; {PASS}"], [], {"authserv_id": "stamp.elsewhere.example"}, False),
    ("imap.example.net", [], ["mx.example.net"], {}, False),
])
def test_imap_mail_is_trusted_only_by_its_own_servers_checks(tmp_path, host, stamps, received, extra, found):
    from email.utils import format_datetime
    from datetime import datetime, UTC
    from hermes_cli.oma_campaigns.directory_imap import ImapMailbox, normalize

    lines = [f"Received: {DELIVERED.format(name)}" for name in received]
    lines += [f"Authentication-Results: {stamp}" for stamp in stamps]
    lines += ["From: Dodo <hello@dodopayments.com>", f"To: {EMAIL}", "Subject: Your login code",
              f"Date: {format_datetime(datetime.now(UTC))}", "", "Your login code is 908172."]
    imap = ImapMailbox({"host": host, "username": EMAIL, "password": "app-password", **extra})
    message = normalize("\r\n".join(lines).encode(), imap.settings)
    assert "app-password" not in repr(message)
    imap.fetch = lambda since: [message]
    result = web.directory_inbox(tmp_path, "dodopayments-com", EMAIL, int(time()) - 60, imap=imap)
    assert result["found"] is found
    # Mail that fails the check is still named to the owner, without its code.
    assert found or (result["mismatch"][0]["from"] == "hello@dodopayments.com" and "908172" not in repr(result))


def test_code_shown_only_as_an_image_is_handed_to_vision(tmp_path):
    since = int(time()) - 60
    png = urlsafe_b64encode(b"\x89PNG fake").decode()
    message = _message('<p>Here is your code:</p><img src="https://cdn.dodopayments.com/code.png" alt="">'
                       '<img src="https://t.dodopayments.com/open.gif" width="1" height="1">',
                       parts=[{"mimeType": "image/png", "filename": "code.png", "body": {"data": png}},
                              {"mimeType": "image/png", "filename": "x.png", "body": {"attachmentId": "att1"}}])
    result = web.directory_inbox(tmp_path, "dodopayments-com", EMAIL, since, gmail=Gmail([message]))
    assert result["code"] is None and "vision_analyze" in result["hint"]
    images = result["images"]
    assert images[0] == "https://cdn.dodopayments.com/code.png" and "open.gif" not in "".join(images)
    saved = [path for path in images if path.startswith(str(tmp_path))]
    assert saved and all(Path(path).stat().st_mode & 0o077 == 0 for path in saved)
    assert "https://files.composio.dev/attachment.png" in images


def test_imap_inbox_reads_inbox_and_junk_with_the_same_checks(tmp_path):
    from email.message import EmailMessage
    from email.utils import format_datetime
    from datetime import datetime, UTC
    from hermes_cli.oma_campaigns.directory_imap import ImapMailbox

    mail = EmailMessage()
    mail["Authentication-Results"] = "mx.example.net; dmarc=pass header.from=dodopayments.com"
    mail["From"] = "Dodo <hello@dodopayments.com>"
    mail["To"] = "listings@demo.example"
    mail["Subject"] = "Your login code"
    mail["Date"] = format_datetime(datetime.now(UTC))
    mail.set_content("Your login code is 908172.")
    raw = mail.as_bytes()

    class Server:
        selected = []

        def login(self, user, password):
            assert (user, password) == ("listings@demo.example", "app-password")

        def list(self):
            return "OK", [b'(\\HasNoChildren) "/" "INBOX"', b'(\\HasNoChildren \\Junk) "/" "Junk"']

        def select(self, folder, readonly):
            assert readonly
            self.selected.append(folder)
            return "OK", [b"1"]

        def search(self, charset, *criteria):
            return "OK", [b"1"] if self.selected[-1] == '"Junk"' else [b""]

        def fetch(self, number, query):
            return "OK", [(b"1 (RFC822 {%d}" % len(raw), raw), b")"]

        def logout(self):
            pass

    server = Server()
    imap = ImapMailbox({"host": "imap.example.net", "username": "listings@demo.example", "password": "app-password"},
                       connect=lambda host, port: server)
    result = web.directory_inbox(tmp_path, "dodopayments-com", EMAIL, int(time()) - 60, imap=imap)
    assert result["code"] == "908172" and server.selected == ['"INBOX"', '"Junk"']
