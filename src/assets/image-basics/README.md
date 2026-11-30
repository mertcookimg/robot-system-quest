# L15 image-processing sample

`still-life.png` is an original AI-generated, photograph-style illustration created
with the built-in image generation tool on 2026-11-30. It is a teaching sample,
not a photograph captured by a robot camera. No third-party photograph is used.

The composition provides distinct red, yellow, blue and green regions, smooth
background areas, object boundaries, and fine cloth detail for the four experiments.

`still-life.rgb.json` contains the same image resampled to 220 × 160 pixels, stored
as row-major, interleaved 8-bit RGB bytes encoded in Base64. Alpha is opaque.
It is included in the lesson bundle so all experiments use identical source data
without an asynchronous image load. The full-size PNG is a source asset only;
it is not downloaded by the lesson.

To regenerate the RGB data after changing the PNG, run in Windows PowerShell
from the repository root:

```powershell
./scripts/prepare-image-basics.ps1
```

The preparation script uses high-quality bicubic resampling and preserves the
source aspect ratio. The committed RGB data works on every supported platform;
normal builds do not need PowerShell or an image conversion dependency.

## Generation prompt

Use case: photorealistic-natural. Asset type: sample image inside an undergraduate image-processing interactive lesson. Create one beautiful editorial still-life photograph, horizontal landscape aspect ratio 11:8. On a pale warm-grey matte tabletop, a ripe red tomato with a small green stem near the front left, a vivid yellow lemon toward the front right, and a simple cobalt-blue ceramic mug behind them form a relaxed balanced triangular composition. A small folded ivory linen napkin with fine dark-blue woven stripes peeks out at the lower right. A couple of natural green leaves beside the fruit. Close framing, three-quarter view from slightly above, all objects entirely visible with generous clean background around their silhouettes. Soft directional daylight from upper left, gentle realistic contact shadows, tactile ceramic and citrus skin, tasteful contemporary food/editorial photography. Rich but natural red, yellow, green and blue; not neon. Most of the background is smooth, untextured and light, while objects have crisp contours and the napkin provides fine detail. Large clearly recognizable objects must remain distinct when reduced to 220 by 160 pixels. Deep enough focus that every object and the cloth texture are sharp; no bokeh. Professional photographic quality, no cartoon styling, no CGI plastic look, no robot, no illustrated outlines, no text, no letters, no logo, no watermark, no frame, no UI. Single image, no panels.
