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


def test_the_text_captcha_is_the_picture_beside_its_field_not_a_logo():
    # 2captcha.com/demo/normal: its logo (alt "2Captcha") also matches, far from the answer field.
    logo = {"tag": "img", "box": {"x": 724, "y": 10, "width": 140, "height": 36}, "hint": "2Captcha logo"}
    real = {"tag": "img", "box": {"x": 1010, "y": 300, "width": 250, "height": 60}, "hint": "captcha image"}
    field = {"box": {"x": 1010, "y": 410, "width": 250, "height": 46}, "hint": "Enter text from the image", "name": ""}
    [challenge] = classify(page(main_facts={"images": [logo, real], "inputs": [field]}))
    assert (challenge.kind, challenge.box.y, challenge.facts["image"]["hint"]) == ("text", 300, "captcha image")


def test_cloudflare_page_turnstile_behind_a_closed_shadow_root_is_found_by_its_host():
    # scrapingcourse.com/cloudflare-challenge: the widget's frame reports no address and no position.
    hidden = frame(1, "", {}, None)
    main = {"title": "Just a moment...", "cloudflare": True, "tokens": {"cf-turnstile-response": 0},
            "turnstileHosts": [{"x": 832, "y": 304, "width": 300, "height": 65}]}
    found = classify(page(hidden, main_facts=main))
    assert [c.kind for c in found] == ["cloudflare", "turnstile"]
    assert found[1].box is not None
    assert (found[1].box.x, found[1].box.height, found[1].state) == (832, 65, "checkbox")
    main["tokens"] = {"cf-turnstile-response": 900}            # passed: nothing left to click
    assert [c.kind for c in classify(page(hidden, main_facts=main))] == ["cloudflare"]


def test_a_firewall_block_page_is_blocked_not_a_check():
    main = {"title": "Attention Required! | Cloudflare", "cloudflare": True, "blocked": "Sorry, you have been blocked"}
    assert kinds(page(main_facts=main)) == [("blocked", "blocked")]


def test_invisible_and_v3_recaptcha_anchors_are_score_checks_not_checkboxes():
    # 2captcha.com/demo/recaptcha-v2-invisible and /recaptcha-v3: an anchor frame with no checkbox in it.
    anchor = frame(1, "https://www.google.com/recaptcha/api2/anchor?ar=1&k=6Lc&co=x&size=invisible&cb=1",
                   {"recaptcha": {"anchor": None}}, {"x": 0, "y": 0, "width": 256, "height": 60})
    hidden = frame(2, BFRAME, {"recaptcha": {}}, {"x": -9999, "y": -9999, "width": 400, "height": 580})
    assert kinds(page(anchor, hidden)) == [("recaptcha-invisible", "score")]
    # Google opens a picture puzzle for it: that one is solved like any open reCAPTCHA.
    shown = frame(2, BFRAME, {"recaptcha": {"image": True, "desc": "Select all images with buses"}},
                  {"x": 60, "y": 100, "width": 400, "height": 580})
    assert kinds(page(anchor, shown)) == [("recaptcha", "open")]


def test_mtcaptcha_text_inside_its_frame_is_paired_on_screen():
    # 2captcha.com/demo/mtcaptcha: the widget frame at (984, 311); its picture and field are measured inside it.
    inner = {"images": [{"tag": "img", "box": {"x": 10, "y": 40, "width": 200, "height": 60}, "hint": "mtcap-image-1"}],
             "inputs": [{"box": {"x": 10, "y": 110, "width": 200, "height": 36}, "hint": "mtcap-inputtext-1",
                         "name": "", "id": "mtcap-inputtext-1"}]}
    widget = frame(1, "https://service.mtcaptcha.com/mtcv1/client/iframe.html?v=1&sitekey=MTPublic-x", inner,
                   {"x": 984, "y": 311, "width": 300, "height": 176})
    main = {"tokens": {"mtcaptcha-verifiedtoken": 0}}
    [challenge] = classify(page(widget, main_facts=main))
    assert (challenge.kind, challenge.state) == ("mtcaptcha", "open")
    assert challenge.facts["image"]["box"] == {"x": 994, "y": 351, "width": 200, "height": 60}
    assert challenge.facts["input"]["box"]["y"] == 421
    main["tokens"] = {"mtcaptcha-verifiedtoken": 300}
    assert kinds(page(widget, main_facts=main)) == [("mtcaptcha", "solved")]


def test_coordinates_use_the_real_viewport_not_the_fingerprints_inner_width():
    # Camoufox reported innerWidth 2560 while drawing a 1920-wide page: crops scaled by 0.75 missed the puzzle.
    from oma_captcha.detect import viewport_size
    scan = page(main_facts={"width": 2560, "height": 1384, "clientWidth": 1905, "clientHeight": 984})
    assert viewport_size(scan) == (1905, 984)
    scan["viewport"] = {"width": 1920, "height": 984}
    assert viewport_size(scan) == (1920, 984)


def test_geetest_counts_as_passed_once_its_answer_fields_are_in_the_form():
    # 2captcha.com/demo/geetest-v4 passed on the verify button alone; the solver kept looking for a slider.
    panel = {"geetest": {"panel": True, "slider": False}}
    assert kinds(page(main_facts={**panel, "tokens": {"pass_token": 0}})) == [("geetest", "open")]
    assert kinds(page(main_facts={**panel, "tokens": {"pass_token": 64}})) == [("geetest", "solved")]
    assert kinds(page(main_facts={**panel, "tokens": {"geetest_validate": 32}})) == [("geetest", "solved")]
    # 2captcha's v4 page: no answer fields, but the widget's button turns to "Verification Success".
    shown = {"geetest": {"panel": True, "slider": False, "success": True}}
    assert kinds(page(main_facts=shown)) == [("geetest", "solved")]
