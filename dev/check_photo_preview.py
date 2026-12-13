"""With P2B served locally: python dev/check_photo_preview.py http://localhost:8000/p2b/
Uses Playwright and Chrome with a disposable browser profile.
"""
import base64
import sys

from playwright.sync_api import expect, sync_playwright


with sync_playwright() as pw:
    browser = pw.chromium.launch(channel="chrome")
    page = browser.new_page()
    workers = []
    page.on("worker", lambda worker: workers.append(worker))
    page.goto(sys.argv[1])
    photo = page.evaluate("""() => {
      const c=document.createElement('canvas'); c.width=160; c.height=120;
      const ctx=c.getContext('2d');
      for (const [i,color] of ['#e7d8ac','#713b53','#6f9073','#414865'].entries()) {
        ctx.fillStyle=color; ctx.fillRect(i*40,0,40,120);
      }
      return c.toDataURL().split(',')[1];
    }""")
    page.evaluate("""() => {
      const decode=window.createImageBitmap;
      window.createImageBitmap=async (...args)=>{
        window.createImageBitmap=decode;
        await new Promise(resolve=>window.finishOpen=resolve);
        return decode(...args);
      };
    }""")
    page.locator("#photo-file").set_input_files({
        "name": "bands.png", "mimeType": "image/png", "buffer": base64.b64decode(photo),
    })
    dialog = page.locator("#prepare")
    action = page.locator("#generate")
    accept = page.get_by_role("button", name="Use this plan", exact=True)
    proof = page.locator("#ink-study")
    method = page.locator("#carving-detail")
    saved_art = page.locator("#art")
    opening=page.get_by_role("status").filter(has_text="Opening photograph")
    expect(opening).to_be_in_viewport()
    page.wait_for_function("typeof window.finishOpen==='function'")
    page.evaluate("window.finishOpen()")
    expect(dialog).to_be_visible()
    expect(page.locator("#open-activity")).to_be_empty()

    # Hold a worker failure until the visible status can be inspected, then retry normally.
    page.evaluate("""() => {
      const send=Worker.prototype.postMessage;
      Worker.prototype.postMessage=function(){
        Worker.prototype.postMessage=send;
        window.failPreview=()=>this.dispatchEvent(new MessageEvent('message',{data:{error:'Preview interrupted'}}));
      };
    }""")
    page.emulate_media(reduced_motion="reduce")
    action.click()
    working=dialog.get_by_role("status").filter(has_text="Preparing ink preview")
    expect(working).to_be_in_viewport()
    mat=page.get_by_role("group",name="Block plan preview")
    for viewport in [{"width":1280,"height":800},{"width":390,"height":844}]:
        page.set_viewport_size(viewport)
        mat.scroll_into_view_if_needed()
        area,notice=mat.bounding_box(),working.bounding_box()
        for axis,size in [("x","width"),("y","height")]:
            assert abs(area[axis]+area[size]/2-notice[axis]-notice[size]/2)<=1
    page.set_viewport_size({"width":1280,"height":720})
    assert working.evaluate("el=>getComputedStyle(el,'::before').animationName") == "none"
    expect(accept).to_be_disabled()
    page.wait_for_function("typeof window.failPreview==='function'")
    page.evaluate("window.failPreview()")
    expect(page.locator("#prepare-note")).to_have_text("Preview interrupted")
    expect(page.locator("#preview-activity")).to_be_empty()
    expect(action).to_be_enabled()
    page.emulate_media(reduced_motion="no-preference")

    def layout():
        return dialog.evaluate("""d => {
          const pane=d.querySelector('.prep-grid');
          const rect=e=>{const {x,y,width,height}=e.getBoundingClientRect();return [x,y,width,height]};
          return [window.scrollY,d.scrollTop,pane.scrollTop,pane.scrollHeight,rect(d),
            ...['.photo-mat','#study-proof','#carving-detail','#prep-plan-title','.prep-actions'].map(s=>rect(d.querySelector(s)))];
        }""")

    def preview():
        expect(accept).to_be_visible()
        expect(accept).to_be_disabled()
        expect(action).to_be_visible()
        action.scroll_into_view_if_needed()
        area = page.locator("#study-proof").bounding_box()
        button = action.bounding_box()
        for axis, size in [("x", "width"), ("y", "height")]:
            assert abs((button[axis] + button[size]/2) - (area[axis] + area[size]/2)) <= 1
        before = layout()
        n = len(workers)
        action.click()
        expect(accept).to_be_enabled(timeout=20000)
        expect(action).to_be_hidden()
        expect(dialog).to_be_visible()
        expect(proof).to_be_visible()
        expect(page.locator("#study-proof canvas")).to_have_count(1)
        assert proof.evaluate("""c => {
          const mat=c.closest('#study-proof'), style=getComputedStyle(mat);
          const width=mat.clientWidth-parseFloat(style.paddingLeft)-parseFloat(style.paddingRight);
          return Math.abs(c.clientWidth-width)<=1 && getComputedStyle(c).objectFit==='contain';
        }"""), "The ink proof should have the full preview width without cropping"
        assert layout() == before, "Generating the proof moved a control or changed the scroll position"
        assert len(workers) == n + 1

    for i, choice in enumerate(["interpret", "bold", "balanced", "fine", "pixel"]):
        if i:
            page.locator("#prepare-again").click()
        method.select_option(choice)
        preview()
        if choice == "interpret":
            canvas = page.locator("#source-preview")
            page.locator("#guide-tool").select_option("keep")
            canvas.hover()
            cursor = canvas.evaluate("c => decodeURIComponent(getComputedStyle(c).cursor)")
            assert "<circle" in cursor and "crosshair" not in cursor
            canvas.click(position={"x": 40, "y": 30})
            expect(page.locator("#undo-guide")).to_be_enabled()
            page.locator("#undo-guide").click()
            page.locator("#guide-tool").select_option("none")
            assert canvas.evaluate("c => !getComputedStyle(c).cursor.includes('url(')")
            preview()
        expect(page.locator("#study-description")).to_contain_text("inks used")
        if choice == "pixel":
            page.locator("#smooth").uncheck()
            expect(proof).to_be_hidden()
            preview()
        # With this sub-640px fixture the preview and accepted artwork are both 1:1.
        image = proof.evaluate("c => c.toDataURL()")
        n = len(workers)
        accept.click()
        expect(dialog).not_to_be_visible()
        expect(saved_art).to_have_attribute("href", image)
        expect(page.locator("#save-state")).to_have_text("Saved on this device")
        assert len(workers) == n

    page.locator("#prepare-again").click()
    page.locator("#budget").select_option("1")
    preview()
    assert proof.evaluate("c => c.toDataURL()") != image
    method.select_option("bold")
    expect(proof).to_be_hidden()
    preview()
    page.locator("#crop").select_option("1")
    expect(proof).to_be_hidden()
    preview()
    page.locator("#cancel-prep").click()
    page.reload()
    expect(saved_art).to_have_attribute("href", image)
    swatch = page.locator("#detail input[type=color]").first
    swatch.fill("#427b81")  # One channel away from Mokuri's Tidal teal.
    expect(page.locator("#detail .bp-inspector-name")).to_have_text("Tidal teal")
    expect(page.locator("#blocks .bp-block-card.active .bp-block-name")).to_contain_text("Tidal teal")
    expect(swatch).to_have_value("#427b81")
    page.locator("#undo").click()
    expect(saved_art).to_have_attribute("href", image)
    page.locator("#prepare-again").click()
    expect(method).to_have_value("pixel")
    expect(page.locator("#budget")).to_have_value("5")
    page.set_viewport_size({"width": 390, "height": 844})
    for choice in ["interpret", "fine"]:
        method.select_option(choice)
        preview()
        assert layout()[2] > 0, "Narrow-screen check needs a scrolled planning pane"
        assert accept.bounding_box()["y"] + accept.bounding_box()["height"] <= 844
    browser.close()
    print("Previews stay in place on desktop and phone; only a current proof can be accepted, and Cancel preserves the saved plan.")
