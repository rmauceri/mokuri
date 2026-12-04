# Photo to Blocks

Photo to Blocks is Mokuri's standalone, local-first photo workbench.
Serve this repository over HTTPS (or localhost) and open `/p2b/` relative to the
site root. On Vercel, `/p2b` redirects to `/p2b/` so either address works.
No build, account, or AI service is required. Open a JPEG, PNG, or
WebP. In **Prepare the photo**, drag the crop corners to resize the frame or
drag inside it to reposition. Choose an aspect ratio or freeform crop, rotate
in quarter turns, and use **Straighten** and the thirds grid to level a horizon.
**Center crop** preserves the crop size; **Reset frame** restores the original.

New photographs default to **Print interpretation**. All methods use colors
from the cropped photograph.
Choose **1–8 target ink blocks**; paper is not an ink and simple subjects may
need fewer blocks. In **Plan & preview the blocks**, select **Preview** in the
center of the empty proof area. While the preview is being prepared, its status
indicator appears in place of the Preview button. The ink proof fills the preview without cropping,
with swatches and the actual ink count below. The two sections sit side
by side on wide screens and stack on phones. Change settings and preview again, or use **Use this plan** to accept
the exact ink shapes shown without regenerating them. Cancel leaves the open
plan unchanged. The accepted shapes become the editable plan and transfer
sheets. Existing saved plans keep their approved inks, including older studio
presets, until you accept a new preview. The **Keep local detail** and **Quiet
this area** brushes show their footprint on the cropped image; reframing clears
these guides.

Choose **Directional Cut** beside Print interpretation in **Block plan approach**
for broad color shapes with gouge marks that follow highlights in the photo.
Each mark is bare paper in the editable separation and on the carving sheets,
not a texture added to the proof. Smooth skies or water may have no cuts.
Directional Cut starts at three inks on a new photo unless you already chose a
target. Try any target from 1 to 8: fewer inks simplify the masses; extra inks
split them into related colors without adding more gouges. Keep favors cuts
along local highlights; Quiet suppresses them. To compare methods on an open
plan, use **Prepare photograph…** and preview the same crop before accepting.

Direct **Bold**, **Balanced**, and **Fine** separation modes group adjacent colors at the
intended print scale before choosing inks, then smooth the shared boundaries
between inks. Fine keeps tighter turns; Bold allows broader curves. This
changes the cut lines in the proof and transfer sheets
together, without introducing intermediate ink colors. Saved plans keep their
existing outlines until you regenerate; **Photographic** retains pixel-based
separation. The original is retained; the editable
separation uses a grid up to 3000 pixels on its longest edge.

The preview uses Studio’s drag-to-pan, wheel zoom and two-finger pinch.
**Fit to view** (or `0`) restores the whole block. In **Physical Proof**, choose
**Reassign shape…** before tapping a connected area, choosing an ink or paper,
and applying. Ordinary taps, drags and pinches do not select any shapes.
The block list uses Studio’s inclusion checkboxes, Ink/Paper badges, print-order
grips (drag or use the up/down arrow keys), and **Combine…** / **Separate block**.
Use the color swatch in block details to change an ink. The block takes the
nearest Mokuri color name, but the proof and guide use the exact color you chose.
Selecting an ink from the proof opens its **Block Surface** on the actual
printer sheets. **Carve Away** switches the ink-sheet polarity (black means cut,
not keep); **Physical Proof** shows the included inks without changing the last
chosen printing polarity. **Reassign shape…** temporarily shows all inks for editing.
Paper reveals remain unprinted; check a Paper card to add a separate mask guide.
Select **Carve & Inking Guide** at the bottom of the list to inspect the last
page, or uncheck it to omit it.

Select an ink block and open **Review carving detail** to compare its pixel-based
reference and proposed surface at the same scale. Set a minimum island area
and a tool width to highlight small islands, narrow raised areas and narrow
carved gaps. These are estimates, not a guarantee of carveability. Preview
merging compact flecks into their neighbors, skip a shape in that batch,
or select and widen a stem. To recover a detail that grouping removed, click
its footprint on the reference and choose **Restore reference shape**.
Only **Apply review** changes the plan; Undo restores
it. Changing paper size or margins changes the review measurements, not the
artwork. To regroup at the new size, reopen **Prepare photograph…**.

Mokuri Studio Block Plan and Photo to Blocks use the same physical layout and
kento engine. Photo to Blocks follows the existing planner's controls and
actual-size Letter/A4 tiling; it does not change Mokuri Studio's Block Plan UI
or add a Key Block to a photograph. Custom paper width and height are literal,
independent of block orientation. Reopening an older photo plan preserves its
previously printed dimensions. Photo to Blocks starts from a
**print-reading photograph**: paste hanshita face down, or transfer the mirrored
Carbon / Graphite sheet directly. **Print Block Plan** prepares the included
sheets and opens the browser's print dialog directly. Choose a printer or
**Save as PDF**. Transfer sheets have white registration gutters, black kento
marks, and dashed outlines for the paper and image. **Guides** can hide the
outlines in the workbench without removing them from print. Ink sheets come
first, followed by any paper masks and the optional workshop guide. Use Actual
Size / 100% and check the guide's one-inch scale.
The current workbench autosaves on this device; **Save plan file** includes the original
photo and exact edited masks for portable reopening. After its first successful
online installation the photo studio works offline. A downloaded update takes
effect after all Photo to Blocks tabs or installed app windows close and the
studio is reopened; saved plans stay on the device. Hosted artistic
interpretation is not part of this local release.
