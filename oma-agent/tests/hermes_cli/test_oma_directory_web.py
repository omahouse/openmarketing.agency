"""Exercise browser-delivered directory accounts and the trusted inbox reader without network access."""

from base64 import urlsafe_b64encode
from pathlib import Path
from time import time

import pytest

from hermes_cli.oma_campaigns import directory_web as web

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
    assert result["found"] is False and result["mismatch"] == [{"from": "hello@saasgems.com", "received_at": at}]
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
        == [{"from": "hi@saasaitools.com", "received_at": at}]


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
