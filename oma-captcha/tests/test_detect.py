"""The classifier on scans shaped like the plugin's: each kind, its state, and frame coordinates."""

from oma_captcha.detect import classify


def frame(index, url, facts=None, box=None, main=False):
    return {"index": index, "url": url, "name": "", "main": main, "box": box, "facts": facts or {}}


def page(*frames, main_facts=None):
    main = {"width": 1600, "height": 900, "tokens": {}, "widgets": [], "images": [], "inputs": [], "phrases": [],
            **(main_facts or {})}
    return {"url": "https://example.com/signup", "frames": [frame(0, "https://example.com/signup", main, main=True), *frames]}


ANCHOR = "https://www.google.com/recaptcha/api2/anchor?k=abc"
BFRAME = "https://www.google.com/recaptcha/api2/bframe?k=abc"
HC_BOX = "https://newassets.hcaptcha.com/captcha/v1/x/static/hcaptcha.html#frame=checkbox&id=1"
HC_CHALLENGE = "https://newassets.hcaptcha.com/captcha/v1/x/static/hcaptcha.html#frame=challenge&id=1"


def kinds(scan):
    return [(c.kind, c.state) for c in classify(scan)]


def test_nothing_on_a_plain_page():
    assert classify(page()) == []


def test_recaptcha_checkbox_then_open_puzzle_then_solved():
    anchor = frame(1, ANCHOR, {"recaptcha": {"anchor": {"checked": False}}}, {"x": 50, "y": 400, "width": 304, "height": 78})
    hidden = frame(2, BFRAME, {"recaptcha": {}}, {"x": -9999, "y": -9999, "width": 400, "height": 580})
    challenges = classify(page(anchor, hidden, main_facts={"widgets": [{"kind": "recaptcha", "sitekey": "6Lc", "visible": True}]}))
    assert [(c.kind, c.state, c.frame) for c in challenges] == [("recaptcha", "checkbox", 1)]
    assert challenges[0].sitekey == "6Lc"

    shown = frame(2, BFRAME, {"recaptcha": {"image": True, "desc": "Select all images with buses"}},
                  {"x": 60, "y": 100, "width": 400, "height": 580})
    [challenge] = classify(page(anchor, shown))
    assert (challenge.state, challenge.frame, challenge.box.y) == ("open", 2, 100)

    ticked = frame(1, ANCHOR, {"recaptcha": {"anchor": {"checked": True}}}, {"x": 50, "y": 400, "width": 304, "height": 78})
    assert kinds(page(ticked, shown)) == [("recaptcha", "solved")]


def test_a_filled_response_token_means_solved_even_without_the_tick():
    anchor = frame(1, ANCHOR, {"recaptcha": {"anchor": {"checked": False}}}, {"x": 50, "y": 400, "width": 304, "height": 78})
    assert kinds(page(anchor, main_facts={"tokens": {"g-recaptcha-response": 480}})) == [("recaptcha", "solved")]


def test_invisible_recaptcha_is_score_only():
    scan = page(main_facts={"widgets": [{"kind": "recaptcha", "size": "invisible", "sitekey": "6Le", "visible": False}]})
    assert kinds(scan) == [("recaptcha-invisible", "score")]


def test_hcaptcha_checkbox_and_challenge():
    box = frame(1, HC_BOX, {"hcaptcha": {"checkbox": {"checked": False}}}, {"x": 40, "y": 500, "width": 303, "height": 78})
    assert kinds(page(box)) == [("hcaptcha", "checkbox")]
    open_ = frame(2, HC_CHALLENGE, {"hcaptcha": {"prompt": "Please click each image containing a bicycle", "tasks": 9}},
                  {"x": 400, "y": 80, "width": 520, "height": 570})
    [challenge] = classify(page(box, open_))
    assert (challenge.state, challenge.frame) == ("open", 2)


def test_turnstile_and_the_cloudflare_page_check():
    widget = frame(1, "https://challenges.cloudflare.com/cdn-cgi/challenge-platform/h/b/turnstile/if/ov2/av0/rcv/x",
                   {}, {"x": 100, "y": 300, "width": 300, "height": 65})
    assert kinds(page(widget)) == [("turnstile", "checkbox")]
    assert kinds(page(widget, main_facts={"tokens": {"cf-turnstile-response": 700}})) == [("turnstile", "solved")]
    interstitial = page(widget, main_facts={"cloudflare": True, "title": "Just a moment..."})
    assert [c.kind for c in classify(interstitial)] == ["cloudflare", "turnstile"]


def test_text_captcha_beside_its_field():
    facts = {"images": [{"box": {"x": 300, "y": 600, "width": 150, "height": 50}, "hint": "captcha.php"}],
             "inputs": [{"box": {"x": 470, "y": 610, "width": 160, "height": 32}, "name": "captcha_code"}]}
    [challenge] = classify(page(main_facts=facts))
    assert challenge.kind == "text" and challenge.facts["input"]["box"]["x"] == 470


def test_boxes_inside_a_frame_are_moved_to_the_screen():
    facts = {"images": [{"box": {"x": 10, "y": 20, "width": 150, "height": 50}}],
             "inputs": [{"box": {"x": 170, "y": 25, "width": 160, "height": 32}}]}
    [challenge] = classify(page(frame(1, "https://forms.example.org/embed", facts, {"x": 200, "y": 300, "width": 500, "height": 200})))
    assert (challenge.box.x, challenge.box.y) == (210, 320)
    assert challenge.facts["input"]["box"] == {"x": 370, "y": 325, "width": 160, "height": 32}


def test_a_hosted_challenges_own_images_are_not_a_text_captcha():
    facts = {"hcaptcha": {"prompt": "Please click each image containing a boat", "tasks": 9},
             "images": [{"box": {"x": 10, "y": 20, "width": 120, "height": 120}, "hint": "imgs.hcaptcha.com"}],
             "inputs": [{"box": {"x": 10, "y": 200, "width": 100, "height": 30}, "name": "captcha"}]}
    challenge = frame(1, HC_CHALLENGE, facts, {"x": 400, "y": 80, "width": 520, "height": 570})
    assert [c.kind for c in classify(page(challenge))] == ["hcaptcha"]


def test_geetest_press_and_hold_and_proof_of_work():
    geetest = {"geetest": {"panel": True, "slider": True, "bg": "https://static.geetest.com/bg.png",
                           "slice": "https://static.geetest.com/slice.png"}}
    assert kinds(page(main_facts=geetest)) == [("geetest", "open")]
    assert kinds(page(main_facts={"pressHold": True})) == [("perimeterx", "open")]
    pow_ = {"widgets": [{"kind": "friendly", "visible": True, "box": {"x": 0, "y": 0, "width": 300, "height": 70}}]}
    assert kinds(page(main_facts=pow_)) == [("friendly", "waiting")]
    assert kinds(page(main_facts={**pow_, "tokens": {"frc-captcha-solution": 300}})) == [("friendly", "solved")]


def test_hosted_kinds_by_frame_address_and_the_order_they_are_worked():
    arkose = frame(1, "https://client-api.arkoselabs.com/fc/gc/?token=x", {}, {"x": 500, "y": 100, "width": 400, "height": 400})
    turnstile = frame(2, "https://challenges.cloudflare.com/cdn-cgi/challenge-platform/x", {}, {"x": 100, "y": 700, "width": 300, "height": 65})
    datadome = frame(3, "https://geo.captcha-delivery.com/captcha/?initialCid=x", {}, {"x": 0, "y": 0, "width": 1600, "height": 900})
    assert [c.kind for c in classify(page(arkose, turnstile, datadome))] == ["datadome", "arkose", "turnstile"]


def test_challenge_words_alone_fall_back_to_the_vision_loop():
    assert kinds(page(main_facts={"phrases": ["press and hold"]})) == [("generic", "open")]
