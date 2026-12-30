"""Write the slides twice from one description: RootTwin_presentation.pptx (native text, shapes, charts with editable data, speaker
notes, alternative texts, sections) and RootTwin_presentation.html (the same slides for a browser, no PowerPoint needed).

Run:  python presentation/build_pptx.py        needs only python-pptx and Pillow, no Office
Look: node presentation/render.mjs             pictures of all slides in presentation/render/, made from the .html with Chrome
"""
import html
import json
import os
import re
import sys

from lxml import etree
from PIL import ImageFont
from pptx import Presentation
from pptx.chart.data import CategoryChartData
from pptx.dml.color import RGBColor
from pptx.enum.chart import XL_CHART_TYPE, XL_LABEL_POSITION, XL_LEGEND_POSITION
from pptx.enum.shapes import MSO_CONNECTOR, MSO_SHAPE
from pptx.enum.text import MSO_ANCHOR, PP_ALIGN
from pptx.oxml.ns import qn
from pptx.util import Pt

BASE = os.path.dirname(os.path.abspath(__file__))
IMG = os.path.join(BASE, "img")
OUT = os.path.join(BASE, "RootTwin_presentation.pptx")


def numbers():
    """The simulated numbers on the slides, out of the last run on GitHub (reports/*.json): slides and reports cannot say different things."""
    def j(*path):
        with open(os.path.join(BASE, "..", *path), encoding="utf-8") as f:
            return json.load(f)
    usual, rough, new = j("reports", "ops_benchmark.json")["plants"], j("reports", "ops_rough.json")["kinds"]["real"]["plants"], j("reports", "ops_stranger.json")
    weeks, lead = j("reports", "ops_weeks.json")["kinds"], j("frontend", "src", "ops", "lead.json")["all"]
    total = lambda plants, crew, key: sum(p[crew][key] for p in plants.values())
    faults = lambda plants: sum(p["faults"] for p in plants.values())
    broke = lambda plants: tuple(round(100 * total(plants, c, "breakdowns") / faults(plants)) for c in ("rounds", "limits", "agents"))
    mean = lambda crew, key: round(total(usual, crew, key) / len(usual))
    span = lambda crew: (total(weeks["real"]["plants"], crew, "breakdowns"), total(weeks["real"]["plants"], crew + ", not heard", "breakdowns"))
    calls = total(weeks["real"]["plants"], "agents, week", "checks") / sum(p["stretches"] for p in weeks["real"]["plants"].values())          # of the same runs as the bars on this slide
    return dict(saw=round(100 * lead["saw"]), limit=round(100 * lead["limit"]), person=round(100 * lead["person"]), runs=lead["runs"], missed=lead["missed"]["agents"],
                usual=broke(usual), rough=broke(rough), new=broke({"new": new["usual"]}), worn=faults(usual), worn_new=new["usual"]["faults"], tries=sum(p["shifts"] for p in usual.values()),
                stop=(mean("agents", "stopMinPerShift"), mean("rounds", "stopMinPerShift")), late=(mean("agents", "lateMinPerShift"), mean("rounds", "lateMinPerShift")),
                swapped=total(usual, "agents", "wastedJobs"), day=span("day"), week=span("week"), month=span("month"), limits=span("limits, week"), agents=span("agents, week"), calls=int(calls))


N = numbers()
WORDS = "aucune une deux trois quatre cinq six sept huit neuf dix onze douze treize quatorze quinze".split()
word = lambda n: WORDS[n] if n < len(WORDS) else str(n)

# Same tokens as the app (frontend/src/index.css)
C = dict(bg="15181D", panel="1D2128", raised="262B33", line="3A4049", hair="2A2F37",
         ink="E9ECEF", muted="A0A8B5", dim="808999",
         brand="F5C400", alarm="F0565B", warn="F0A020", ok="30A46C", sel="4C8FF5", sb="5B84CC")
HEAD = "Bahnschrift SemiBold SemiConden"
BODY = "Bahnschrift"
ALIGN = {1: PP_ALIGN.LEFT, 2: PP_ALIGN.CENTER, 3: PP_ALIGN.RIGHT}
STEPS = ["La question", "Les agents", "La preuve", "Votre usine", "Le modèle"]
rgb = lambda c: RGBColor.from_string(C.get(c, c))
css = lambda c, a=1.0: "rgb({} {} {} / {:g})".format(*(int(C.get(c, c)[i:i + 2], 16) for i in (0, 2, 4)), a)


class Slide:
    """One slide in both forms. All measures are points on a page of 960 x 540."""
    def __init__(self, pres, layout):
        self.p, self.h, self.title, self.notes = pres.slides.add_slide(layout), [], "", ""

    def put(self, x, y, w, h, style="", inner="", attrs="", back=False):
        s = f'<div style="left:{x:.2f}px;top:{y:.2f}px;width:{w:.2f}px;height:{h:.2f}px;{style}" {attrs}>{inner}</div>'
        self.h.insert(0, s) if back else self.h.append(s)


def back(sl, shape):
    """Behind everything else on the slide."""
    tree = sl.p.shapes._spTree
    tree.remove(shape._element)
    tree.insert(2, shape._element)


def describe(shape, alt="", name=None):
    e = shape._element.xpath(".//p:cNvPr")[0]
    e.set("descr", alt)
    if name:
        shape.name = name


def fr(s):
    """French spacing: nothing breaks before : ; ? ! % € » or after «."""
    s = re.sub(r" (?=[:;?!%€»])", "\u00a0", s).replace("« ", "«\u00a0")
    return re.sub(r"(?<=\d) (?=\d{3}\b)", "\u202f", s)


def face(font):
    return f"font-family:{BODY},'Segoe UI',Arial,sans-serif;" + ("font-weight:600;font-stretch:87.5%;" if font == HEAD else "font-weight:400;font-stretch:100%;")


def write(tf, paras, size, color, font, align, after, line):
    """Text into a frame; gives the same text as HTML. A paragraph is a str or a list of runs, a run a str or (str, style)."""
    out = []
    for i, p in enumerate(paras):
        par = tf.paragraphs[0] if i == 0 else tf.add_paragraph()
        par.alignment, par.space_after, par.line_spacing = ALIGN[align], Pt(after), line
        spans, big = [], 0
        for r in ([p] if isinstance(p, (str, tuple)) else p):
            t, st = (r, {}) if isinstance(r, str) else r
            t = fr(t)
            run, f, s, c = par.add_run(), st.get("font", font), st.get("size", size), st.get("color", color)
            run.text, run.font.name, run.font.size, run.font.bold = t, f, Pt(s), False
            run.font.color.rgb = rgb(c)
            run._r.get_or_add_rPr().set("lang", "fr-FR")
            big = max(big, s)
            spans.append(f'<span style="{face(f)}font-size:{s}px;color:{css(c)}">{html.escape(t)}</span>')
        out.append(f'<p style="margin:0 0 {after}px;line-height:{line * 1.2:.3f};font-size:{big}px;text-align:{["", "left", "center", "right"][align]}">{"".join(spans)}</p>')
    return "".join(out)


def text(sl, x, y, w, h, paras, size=12, color="muted", font=BODY, align=1, after=0, line=1.0, name=None):
    shp = sl.p.shapes.add_textbox(Pt(x), Pt(y), Pt(w), Pt(h))
    tf = shp.text_frame
    tf.margin_left = tf.margin_right = tf.margin_top = tf.margin_bottom = 0
    tf.word_wrap, tf.vertical_anchor = True, MSO_ANCHOR.TOP
    sl.put(x, y, w, h, "", write(tf, paras, size, color, font, align, after, line), 'class="t"')
    if name:
        shp.name = name
    return shp


def alpha(fill, a):
    c = fill._xPr.find(qn("a:solidFill"))[0]
    etree.SubElement(c, qn("a:alpha")).set("val", str(round(a * 100000)))


def box(sl, x, y, w, h, fill=None, line=None, radius=0, opacity=1.0, name=None, alt=""):
    s = sl.p.shapes.add_shape(MSO_SHAPE.ROUNDED_RECTANGLE if radius else MSO_SHAPE.RECTANGLE, Pt(x), Pt(y), Pt(w), Pt(h))
    if radius:
        s.adjustments[0] = min(0.5, radius / min(w, h))
    s.shadow.inherit = False
    if fill:
        s.fill.solid()
        s.fill.fore_color.rgb = rgb(fill)
        if opacity < 1:
            alpha(s.fill, opacity)
    else:
        s.fill.background()
    if line:
        s.line.color.rgb, s.line.width = rgb(line), Pt(0.75)
    else:
        s.line.fill.background()
    describe(s, alt, name)
    sl.put(x, y, w, h, (f"background:{css(fill, opacity)};" if fill else "") + (f"box-shadow:inset 0 0 0 .75px {css(line)};" if line else "") + f"border-radius:{radius}px", "", f'role="img" aria-label="{html.escape(alt)}"' if alt else "")
    return s


def fade(sl, x, y, w, h, stops, angle, name="Dégradé"):
    """The background colour from one opacity to the next, over a photo. stops: (place 0..1, opacity)."""
    s = sl.p.shapes.add_shape(MSO_SHAPE.RECTANGLE, Pt(x), Pt(y), Pt(w), Pt(h))
    s.shadow.inherit = False
    s.line.fill.background()
    pr = s._element.spPr
    grad = etree.fromstring(f'<a:gradFill xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" rotWithShape="1"><a:gsLst>' + "".join(f'<a:gs pos="{round(p * 100000)}"><a:srgbClr val="{C["bg"]}"><a:alpha val="{round(a * 100000)}"/></a:srgbClr></a:gs>' for p, a in stops) + f'</a:gsLst><a:lin ang="{angle * 60000}" scaled="0"/></a:gradFill>')
    pr.insert(list(pr).index(pr.find(qn("a:prstGeom"))) + 1, grad)
    describe(s, "", name)
    sl.put(x, y, w, h, f"background:linear-gradient({90 if angle == 0 else 180}deg," + ",".join(f"{css('bg', a)} {p * 100:g}%" for p, a in stops) + ")")


def area(sl, pts, color, opacity, alt, name):
    b = sl.p.shapes.build_freeform(Pt(pts[0][0]), Pt(pts[0][1]))
    b.add_line_segments([(Pt(x), Pt(y)) for x, y in pts[1:]], close=True)
    s = b.convert_to_shape()
    s.shadow.inherit = False
    s.fill.solid()
    s.fill.fore_color.rgb = rgb(color)
    alpha(s.fill, opacity)
    s.line.fill.background()
    describe(s, alt, name)
    sl.put(0, 0, 960, 540, "", f'<svg viewBox="0 0 960 540" role="img" aria-label="{html.escape(alt)}"><polygon points="{" ".join(f"{x:.1f},{y:.1f}" for x, y in pts)}" fill="{css(color, opacity)}"/></svg>')


def arrow(sl, x1, y1, x2, y2, color="dim"):
    ln = sl.p.shapes.add_connector(MSO_CONNECTOR.STRAIGHT, Pt(x1), Pt(y1), Pt(x2), Pt(y2))
    ln.line.color.rgb, ln.line.width = rgb(color), Pt(1.5)
    etree.SubElement(ln.line._get_or_add_ln(), qn("a:tailEnd")).set("type", "triangle")
    sl.put(0, 0, 960, 540, "", f'<svg viewBox="0 0 960 540" aria-hidden="true"><path d="M{x1} {y1}H{x2 - 4}" stroke="{css(color)}" stroke-width="1.5"/><path d="M{x2} {y2}l-6 -3.5v7z" fill="{css(color)}"/></svg>')


def pic(sl, f, x, y, w, alt, h=None, plain=False, behind=False):
    s = sl.p.shapes.add_picture(os.path.join(IMG, f), Pt(x), Pt(y), Pt(w), Pt(h) if h else None)
    h = s.height / 12700
    if not plain:
        s.auto_shape_type = MSO_SHAPE.ROUNDED_RECTANGLE
        s._element.spPr.find(qn("a:prstGeom")).get_or_add_avLst().append(etree.fromstring(f'<a:gd xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="adj" fmla="val {round(3 / min(w, h) * 100000)}"/>'))
        s.line.color.rgb, s.line.width = rgb("line"), Pt(0.75)
    describe(s, alt)
    if behind:
        back(sl, s)
    sl.put(x, y, w, h, "" if plain else f"border-radius:3px;overflow:hidden;box-shadow:0 0 0 .75px {css('line')}", f'<img src="img/{f}" alt="{html.escape(alt)}">', back=behind)
    return s


def width(s, size, font):
    f = ImageFont.truetype("bahnschrift.ttf", 200)
    try:
        f.set_variation_by_name("SemiBold SemiCondensed" if font == HEAD else "Regular")
    except (OSError, ValueError):
        pass
    return f.getlength(s) / 200 * size


def rail(sl, step, idx, total):
    pic(sl, "tile.png", 48, 24, 14, "Logo RootTwin", plain=True)
    text(sl, 67, 22.5, 74, 16, [[("Root", {"color": "ink"}), ("Twin", {"color": "muted"})]], size=12, font=HEAD)
    x = 150
    for k, label in enumerate(STEPS, start=1):
        font, w = HEAD if k == step else BODY, 0
        w = width(label, 11, font)
        text(sl, x, 23.5, w + 6, 14, [label], size=11, font=font, color="ink" if k == step else "muted" if k < step else "dim")
        if k == step:
            box(sl, x, 41, w, 1.5, fill="brand")
        x += w + 20
    text(sl, 812, 23.5, 100, 14, [f"{idx} / {total}" if total else idx], size=11, color="dim", align=3)


def title(sl, s, x=48, y=58, w=864, h=60, size=27, runs=None):
    ph = sl.p.shapes.title
    ph.left, ph.top, ph.width, ph.height = Pt(x), Pt(y), Pt(w), Pt(h)
    tf = ph.text_frame
    tf.margin_left = tf.margin_right = tf.margin_top = tf.margin_bottom = 0
    tf.word_wrap, tf.vertical_anchor = True, MSO_ANCHOR.TOP
    sl.title = fr(s)
    sl.put(x, y, w, h, "", write(tf, [runs or s], size, "ink", HEAD, 1, 0, 0.95), 'class="t" role="heading" aria-level="1"')
    sl.p.shapes._spTree.append(ph._element)                                   # above photos and fades


def notes(sl, s):
    sl.notes = fr(s)
    sl.p.notes_slide.notes_text_frame.text = sl.notes


def chart(sl, x, y, w, h, head, cats, series, top, step, alt, name):
    """Grouped columns: native in PowerPoint, drawn in the page. series: (name, values, colour)."""
    data = CategoryChartData()
    data.categories = cats
    for n, values, _ in series:
        data.add_series(n, values)
    gf = sl.p.shapes.add_chart(XL_CHART_TYPE.COLUMN_CLUSTERED, Pt(x), Pt(y), Pt(w), Pt(h), data)
    describe(gf, alt, name)
    ch, many = gf.chart, len(series) > 1
    ch.font.name, ch.font.size = BODY, Pt(12)
    ch.font.color.rgb = rgb("muted")
    ch.has_title = True
    r = ch.chart_title.text_frame.paragraphs[0].add_run()
    r.text, r.font.name, r.font.size, r.font.bold = head, HEAD, Pt(15), False
    r.font.color.rgb = rgb("ink")
    ch.has_legend = many
    if many:
        ch.legend.position, ch.legend.include_in_layout = XL_LEGEND_POSITION.TOP, False
    plot = ch.plots[0]
    plot.gap_width, plot.overlap, plot.has_data_labels = 60 if many else 80, -5, True
    dl = plot.data_labels
    dl.position, dl.font.size, dl.font.bold = XL_LABEL_POSITION.OUTSIDE_END, Pt(12), True
    dl.font.color.rgb = rgb("ink")
    for s, (_, _, c) in zip(plot.series, series):
        s.format.fill.solid()
        s.format.fill.fore_color.rgb = rgb(c)
    va, ca = ch.value_axis, ch.category_axis
    va.minimum_scale, va.maximum_scale, va.major_unit = 0, top, step
    va.major_gridlines.format.line.color.rgb, va.major_gridlines.format.line.width = rgb("hair"), Pt(0.75)
    va.format.line.fill.background()
    va.tick_labels.font.size = Pt(10)
    va.tick_labels.font.color.rgb = rgb("dim")
    ca.format.line.color.rgb = rgb("line")
    ca.tick_labels.font.color.rgb = rgb("ink")
    # the same as a picture for the page
    t = lambda px, py, s, sz, c, a="middle", f=BODY: f'<text x="{px:.1f}" y="{py:.1f}" text-anchor="{a}" style="{face(f)}font-size:{sz}px" fill="{css(c)}">{html.escape(s)}</text>'
    X0, X1, Y0, Y1, o = 34, w - 6, h - 24, 66 if many else 40, []
    Y = lambda v: Y0 - (Y0 - Y1) * v / top
    o.append(t(w / 2, 18, head, 15, "ink", f=HEAD))
    if many:
        lx = w / 2 - sum(width(n, 12, BODY) + 34 for n, _, _ in series) / 2
        for n, _, c in series:
            o += [f'<rect x="{lx:.1f}" y="33" width="10" height="10" rx="1.5" fill="{css(c)}"/>', t(lx + 16, 42, n, 12, "muted", "start")]
            lx += width(n, 12, BODY) + 34
    for v in range(0, top + 1, step):
        o += [f'<path d="M{X0} {Y(v):.1f}H{X1}" stroke="{css("line" if v == 0 else "hair")}" stroke-width=".75"/>', t(X0 - 7, Y(v) + 3.5, str(v), 10, "dim", "end")]
    slot, gap = (X1 - X0) / len(cats), 0.6 if many else 0.8
    bw = slot / (len(series) * 1.05 + gap)
    for i, cat in enumerate(cats):
        o.append(t(X0 + slot * (i + 0.5), h - 7, cat, 12, "ink"))
        for k, (_, values, c) in enumerate(series):
            bx = X0 + slot * i + bw * gap / 2 + k * bw * 1.05
            o += [f'<rect x="{bx:.1f}" y="{Y(values[i]):.1f}" width="{bw:.1f}" height="{Y0 - Y(values[i]):.1f}" fill="{css(c)}"/>', t(bx + bw / 2, Y(values[i]) - 5, f"{values[i]:g}".replace(".", ","), 12, "ink", f=HEAD)]
    sl.put(x, y, w, h, "", f'<svg viewBox="0 0 {w} {h}" role="img" aria-label="{html.escape(alt)}">{"".join(o)}</svg>')


# ---------------------------------------------------------------- the file around the slides
def theme(pres):
    """Colours and fonts of the app in the theme: new text and new slides made in PowerPoint fit this dark deck."""
    master = pres.slide_master
    part = next(r.target_part for r in master.part.rels.values() if r.reltype.endswith("/theme"))
    x = etree.fromstring(part.blob)
    a = "{http://schemas.openxmlformats.org/drawingml/2006/main}"
    for tag, c in zip(("dk1", "lt1", "dk2", "lt2", "accent1", "accent2", "accent3", "accent4", "accent5", "accent6", "hlink", "folHlink"),
                      (C["ink"], C["bg"], C["muted"], C["panel"], C["brand"], C["sb"], C["dim"], C["alarm"], C["warn"], C["ok"], C["sel"], C["muted"])):
        e = x.find(f".//{a}clrScheme/{a}{tag}")
        e.clear()
        etree.SubElement(e, f"{a}srgbClr").set("val", c)
    for tag, f in (("majorFont", HEAD), ("minorFont", BODY)):
        x.find(f".//{a}{tag}/{a}latin").set("typeface", f)
    part._blob = etree.tostring(x, xml_declaration=True, encoding="UTF-8", standalone=True)
    master.background.fill.solid()
    master.background.fill.fore_color.rgb = rgb("bg")


def sections(pres, secs):
    ids = [s.get("id") for s in pres.slides._sldIdLst]
    p14, items = "http://schemas.microsoft.com/office/powerpoint/2010/main", sorted(secs.items(), key=lambda kv: kv[1])
    ends = [i for _, i in items[1:]] + [len(ids) + 1]
    body = "".join(f'<p14:section name="{html.escape(n)}" id="{{{k:08X}-0000-4000-8000-{k:012X}}}"><p14:sldIdLst>' + "".join(f'<p14:sldId id="{ids[i - 1]}"/>' for i in range(a, b)) + "</p14:sldIdLst></p14:section>" for k, ((n, a), b) in enumerate(zip(items, ends), start=1))
    ext = etree.fromstring(f'<p:ext xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" uri="{{521415D9-36F7-43E2-AB2F-B90AF26B5E84}}"><p14:sectionLst xmlns:p14="{p14}">{body}</p14:sectionLst></p:ext>')
    root = pres.part._element
    lst = root.find(qn("p:extLst"))
    if lst is None:
        lst = etree.SubElement(root, qn("p:extLst"))
    lst.append(ext)


def build():
    pres = Presentation()
    pres.slide_width, pres.slide_height = Pt(960), Pt(540)
    pres.core_properties.title, pres.core_properties.author, pres.core_properties.language = "RootTwin : présentation au jury", "Team3Musketeers", "fr-FR"
    theme(pres)
    slides = deck(pres, pres.slide_layouts[5])                                 # "Title Only"
    pres.save(OUT)
    web(slides)
    print("saved", OUT, len(slides), "slides")


def deck(pres, title_only):
    total = 11
    secs, slides = {}, []

    def new(idx, section):
        slides.append(Slide(pres, title_only))
        secs.setdefault(section, idx)
        return slides[-1]

    def picture_text(sl, x, y, w, h3, body, size=12):
        text(sl, x, y, w, 74, [[(h3, {"font": HEAD, "size": size + 4, "color": "ink"})], body], size=size, line=1.05, after=2)

    # 1 ─ title
    sl = new(1, "Ouverture")
    pic(sl, "ops_hall.jpg", 258, 0, 702, "La salle de contrôle de RootTwin : cinq postes d'une ligne de production dans un hall, tous en marche", plain=True, behind=True)
    fade(sl, 258, 0, 340, 540, ((0, 1), (1, 0)), 0)                           # the photo fades into the background
    pic(sl, "tile.png", 60, 120, 59, "Logo RootTwin", plain=True)
    title(sl, "RootTwin", x=134, y=106, w=420, h=90, size=75, runs=["Root", ("Twin", {"color": "muted"})])
    text(sl, 60, 220, 420, 70, ["La meilleure panne est celle qui n'arrive pas."], size=30, font=HEAD, color="ink", line=0.95)
    text(sl, 60, 304, 360, 60, ["Des agents remarquent la pièce qui s'use, préparent le remplacement et demandent votre accord. Avant l'arrêt."], size=14, line=1.1)
    text(sl, 60, 462, 400, 34, ["Techathon Capgemini 2026, finale", "Équipe Team3Musketeers"], size=11, line=1.1)
    notes(sl, "Bonjour, nous sommes Team3Musketeers. En demi-finale, vous nous avez posé une question. Nous avons construit la réponse. (10 secondes)")

    # 2 ─ the question of the jury, and the time an agent gives
    sl = new(2, "La question")
    rail(sl, 1, 2, total)
    title(sl, "« Un technicien voit la panne et la répare. À quoi servent vos agents ? »")
    text(sl, 48, 104, 864, 30, [[("Vous avez raison, il la répare. ", {"color": "ink", "font": HEAD}), ("Mais quand il la voit, il est déjà trop tard pour commander la pièce.", {})]], size=17)
    x0, x1, base, top = 48, 912, 404, 206
    X = lambda p: x0 + (x1 - x0) * p / 100
    curve = [(X(0), base)] + [(X(p), base - (base - top) * (p / 100) ** 3.2) for p in range(5, 101, 5)] + [(X(100), base)]          # slowly, then fast
    area(sl, curve, "warn", 0.28, f"L'usure d'une pièce, du premier dommage à l'arrêt. Les agents la remarquent après {N['saw']} % du chemin, un seuil d'alarme après {N['limit']} %, une personne en ronde après {N['person']} %", "Usure de la pièce")
    box(sl, x0, base, x1 - x0, 1, fill="line")
    saw, limit, person = N["saw"], N["limit"], N["person"]
    box(sl, X(saw), 268, X(limit) - X(saw), 38, fill="brand", opacity=0.12, name="Temps gagné")
    text(sl, X(saw) + 12, 278, X(limit) - X(saw) - 24, 20, [[("Le temps que l'agent vous donne : ", {"color": "ink", "font": HEAD}), ("commander, choisir la personne, attendre la pause", {"color": "ink"})]], size=14)
    for p, lab, col, up in ((saw, "Les agents", "brand", True), (limit, "Seuil d'alarme", "sel", True), (person, "Personne en ronde", "ink", False)):
        box(sl, X(p) - 0.75, 212 if up else 206, 1.5, base - (212 if up else 206) + (0 if up else 14), fill=col)
        if up:
            text(sl, X(p) - (0 if p < 50 else 140), 168, 140, 42, [[(f"{p} %", {"font": HEAD, "size": 21, "color": col})], [(lab, {"color": "ink"})]], size=12, align=1 if p < 50 else 3)
        else:
            text(sl, X(p) - 160, 420, 154, 42, [[(f"{p} %", {"font": HEAD, "size": 21, "color": col})], [(lab, {"color": "ink"})]], size=12, align=3)
    text(sl, x0, 412, 200, 16, ["Premier dommage"], size=11, color="dim")
    text(sl, x1 - 60, 412, 60, 16, ["Arrêt"], size=11, color="alarm", align=3)
    text(sl, 48, 474, 864, 30, [f"Moment où chacun remarque la panne, médiane sur {N['runs']} pannes simulées. {N['missed']} n'ont pas été vues par les agents : ces pièces n'avaient aucun capteur proche."], size=10.5, color="dim")
    notes(sl, f"Vous nous avez dit : un technicien voit la panne et la répare. C'est vrai. Mais regardez quand. Voici la vie d'une pièce qui s'use, du premier dommage jusqu'à l'arrêt. Une personne en ronde la remarque après {person} % du chemin. Un seuil d'alarme, après {limit} %. Nos agents, après {saw} %. Tout ce qui est entre les deux, c'est le temps que l'agent donne au technicien : commander la pièce, choisir la personne, attendre la pause. C'est une simulation, et nous le dirons chaque fois. (35 secondes)")

    # 3 ─ the quiet bearing: seen
    sl = new(3, "Les agents")
    rail(sl, 2, 3, total)
    title(sl, "09 h 41. La presse tourne bien. Les agents ont déjà un doute.")
    pic(sl, "ops_seen.jpg", 48, 128, 640, "Le roulement d'entrée de la presse, éclaté en 3D. Au-dessus, la courbe de son usure : vu par les agents tout à gauche, une personne le remarquerait loin à droite, puis l'arrêt")
    for k, (h3, body) in enumerate((("Aucune alarme", "La vibration a bougé de 6,7 %. Le seuil habituel est encore loin."),
                                    ("Une pièce nommée", "Pas « vibration haute », mais « roulement d'entrée, bague extérieure »."),
                                    ("Un avenir visible", "La courbe montre quand une personne l'entendrait, et quand tout s'arrête."))):
        picture_text(sl, 712, 136 + k * 100, 200, h3, body, 12.5)
    text(sl, 48, 486, 864, 16, ["Histoire « Le roulement silencieux », dans la salle de contrôle. Usine, personnes et prix inventés."], size=10.5, color="dim")
    notes(sl, "DÉMO EN DIRECT ICI si tout va bien : page ?ops&lang=fr, les 60 secondes du script (docs/JUDGES_SCRIPT.md), puis reprendre à la diapositive 5. Sinon, raconter : Il est 9 h 41. La presse tourne, aucune alarme. Mais la vibration d'un roulement a quitté sa propre normale, de 6,7 %. Les agents ouvrent la machine en 3D et nomment la pièce. En haut, son avenir : ici les agents l'ont vue, là une personne l'entendrait, et là tout s'arrête. (25 secondes)")

    # 4 ─ the quiet bearing: one question, one plan, one yes
    sl = new(4, "Les agents")
    rail(sl, 2, 4, total)
    title(sl, "Une question, un plan avec son prix, et un humain qui dit oui.")
    cols = [(48, 280, "1", "Ils demandent", "Un signal peut mentir. Une seule mesure, machine en marche : confirmé."),
            (352, 256, "2", "Ils calculent", "240 futurs essayés. Ne rien faire : 39 700 €. Cette nuit : 2 300 €, risque compris."),
            (632, 280, "3", "Vous décidez", "Le Gardien signale 12 % de risque. Vous approuvez, puis le technicien consigne.")]
    for x, w, n, h3, body in cols:
        text(sl, x, 128, w, 66, [[(n + "  ", {"font": HEAD, "size": 18, "color": "brand"}), (h3, {"font": HEAD, "size": 18, "color": "ink"})], body], size=12, line=1.05, after=3)
    pic(sl, "ops_ask.jpg", 48, 206, 280, "Carte du technicien : poser l'analyseur de vibrations sur le palier, au plus près du roulement d'entrée. Boutons : y aller, Amal ou Noor")
    pic(sl, "ops_plan.jpg", 352, 206, 218, "Liste des plans avec leur prix et leur risque. Le premier : pendant l'entretien de nuit, 2 300 €")
    pic(sl, "ops_lock.jpg", 632, 206, 280, "Consignation : six étapes à mettre dans le bon ordre avant de toucher la machine")
    text(sl, 48, 330, 280, 150, [[("0 panne", {"font": HEAD, "size": 30, "color": "ink"})], [("420 € avec les agents", {"size": 14, "color": "ink"})],
                                 [("Le même poste sans eux : 1 panne, 48 900 €", {"size": 12})], [("Simulé, prix inventés, mêmes pannes et mêmes personnes", {"size": 10, "color": "dim"})]], after=4)
    notes(sl, "Un signal peut mentir. Alors les agents posent une seule question au technicien : une mesure, machine en marche. C'est confirmé. Ils essaient 240 futurs. Ne rien faire coûterait environ 40 000 euros. Cette nuit, pendant l'entretien prévu : 2 300, risque compris. Un autre agent, le Gardien, prévient : 12 % de risque de casse avant, la limite est 8. Et c'est un humain qui dit oui. Le technicien garde ses mains, son jugement et son cadenas. À la fin du poste : 420 euros. Le même poste sans agents : une panne, 48 900. (35 secondes)")

    # 5 ─ the agents
    sl = new(5, "Les agents")
    rail(sl, 2, 5, total)
    title(sl, "Six agents, un métier chacun. L'un d'eux a le droit de dire non.")
    agents = [("Veilleur", "Compare chaque signal à sa propre normale, toutes les cinq minutes.", "Statistique cumulée, pas de seuil fixe"),
              ("Diagnosticien", "Nomme la pièce et la panne, ou avoue qu'il ne connaît pas ce motif.", "Bayes, 20 pièces, 29 façons de casser"),
              ("Prévisionniste", "Dit combien de temps il reste, avec une fourchette.", "120 versions de l'avenir"),
              ("Planificateur", "Cherche la pièce, la personne et la pause, et chiffre chaque option.", "24 futurs simulés par option"),
              ("Gardien", "Vérifie chaque plan contre sept règles. Il peut refuser.", "Risque, preuve, habilitation, coût"),
              ("Apprenti", "Compare la prévision à la pièce démontée et corrige.", "Bilan affiché, autonomie méritée")]
    cw = (864 - 2 * 14) / 3
    for k, (nm, does, how) in enumerate(agents):
        x, y = 48 + (k % 3) * (cw + 14), 132 + (k // 3) * 122
        box(sl, x, y, cw, 110, fill="panel", line="brand" if nm == "Gardien" else "hair", radius=3)
        text(sl, x + 14, y + 11, cw - 28, 94, [[(nm, {"font": HEAD, "size": 18, "color": "ink"})], [(does, {"color": "ink"})], [(how, {"size": 10.5, "color": "dim"})]], size=12, after=4, line=1.03)
    box(sl, 48, 386, 864, 84, fill="brand", opacity=0.07, radius=3)
    pic(sl, "person.png", 66, 411, 32, "Icône : une personne", plain=True)
    text(sl, 118, 398, 780, 66, [[("La personne approuve, mesure et consigne. ", {"color": "ink", "font": HEAD, "size": 15})],
                                 ["Aucun modèle de langue ne décide. Il peut choisir quelle question calculer et mettre la réponse en mots. Une phrase avec un chiffre que les agents n'ont pas calculé est jetée."]], size=12, line=1.05, after=3)
    text(sl, 48, 484, 864, 16, ["Pourquoi des « agents » ? Un but, des outils, le choix de la prochaine mesure, un plan qui change quand la réalité change."], size=11)
    notes(sl, "Pourquoi six agents, et pas un tableau de bord ? Parce qu'un tableau montre une valeur, et que personne ne commande la pièce. Le Veilleur remarque. Le Diagnosticien nomme la cause, ou dit qu'il ne la connaît pas. Le Prévisionniste donne le temps qui reste. Le Planificateur cherche la pièce, la personne et la pause. Le Gardien peut refuser. L'Apprenti compare avec la pièce démontée. Et aucun modèle de langue ne décide : il explique, et une phrase avec un chiffre inventé est jetée. (30 secondes)")

    # 6 ─ evidence
    sl = new(6, "La preuve")
    rail(sl, 3, 6, total)
    title(sl, "Bien moins de pièces cassent, même dans une usine jamais vue.")
    chart(sl, 40, 140, 590, 316, "Part des pièces usées qui cassent (%)", ["Nos trois usines", "Conditions difficiles", "Usine jamais vue"],
          [(name, (N["usual"][k], N["rough"][k], N["new"][k]), col) for k, (name, col) in enumerate((("Bonne équipe", "dim"), ("Avec seuils d'alarme", "sb"), ("Avec agents", "brand")))], 100, 25,
          "Part des pièces usées qui cassent. Trois usines connues : bonne équipe {} %, seuils d'alarme {} %, agents {} %. Conditions difficiles : {}, {}, {} %. Usine jamais vue : {}, {}, {} %".format(*N["usual"], *N["rough"], *N["new"]), "Graphique pièces cassées")
    for k, (n, u, lab) in enumerate(((str(N["stop"][0]), " min", f"d'arrêt imprévu en trois jours, contre {N['stop'][1]} avec une bonne équipe seule"), (str(N["late"][0]), " min", f"de retard de livraison en trois jours, contre {N['late'][1]}"),
                                     (str(N["swapped"]), "", f"pièces saines remplacées par erreur en {N['tries']} essais. Les agents se trompent aussi"))):
        text(sl, 664, 146 + k * 104, 248, 46, [[(n, {}), (u, {"size": 20, "color": "muted"})]], size=42, font=HEAD, color="ink", line=0.9)
        text(sl, 664, 192 + k * 104, 248, 40, [lab], size=12, line=1.05)
    text(sl, 48, 466, 864, 44, [f"Simulation : {N['worn']} pièces usées ({N['worn_new']} dans l'usine jamais vue), {N['tries']} essais de trois jours, l'usure de plusieurs semaines tient en quelques heures, prix inventés. « Conditions difficiles » : bruit, mesures perdues, plusieurs produits, chaleur, usure irrégulière. Ce n'est pas une promesse d'économies."], size=10.5, color="dim", line=1.05)
    notes(sl, f"Est-ce que cela change quelque chose ? Nous avons fait jouer les mêmes pannes à trois équipes. Avec une bonne équipe, {N['usual'][0]} % des pièces usées cassent. Avec des seuils d'alarme, {N['usual'][1]}. Avec les agents, {N['usual'][2]}. Dans des conditions difficiles, {N['rough'][2]} : c'est ce chiffre-là que nous retenons. Et dans une usine écrite après les agents, avec des pièces qu'ils n'avaient jamais vues : {N['new'][2]}. Ils se trompent aussi : {word(N['swapped'])} pièces saines remplacées pour rien. Tout cela est simulé, ce n'est pas une promesse d'économies. (35 secondes)")

    # 7 ─ the honest objection
    sl = new(7, "La preuve")
    rail(sl, 3, 7, total)
    title(sl, "« Un bon technicien la trouve. » Oui, s'il regarde chaque pièce chaque jour.")
    rows = [("Chaque pièce regardée chaque jour", *N["day"], "dim"), ("Chaque pièce regardée chaque semaine", *N["week"], "dim"), ("Chaque pièce toutes les quatre semaines", *N["month"], "dim"),
            ("Seuils d'alarme et un regard par semaine", *N["limits"], "sb"), ("Agents et un regard par semaine", *N["agents"], "brand")]
    gx, gw = 338, 520
    G = lambda v: gx + gw * v / N["worn"]
    for v in (0, 50, 100, 150, N["worn"]):
        box(sl, G(v), 176, 0.75, 232, fill="hair")
        text(sl, G(v) - 30, 412, 60, 14, [str(v)], size=10.5, color="dim", align=2)
    text(sl, gx, 150, gw, 18, [f"Pannes sur {N['worn']} pièces usées, en 72 jours"], size=13, font=HEAD, color="ink")
    for k, (lab, a, b, col) in enumerate(rows):
        y = 184 + k * 45
        me = col == "brand"
        text(sl, 48, y + 4, 276, 20, [lab], size=13.5, color="ink" if me else "muted", font=HEAD if me else BODY, align=3)
        box(sl, G(a), y + 3, max(6, G(b) - G(a)), 20, fill=col, radius=3, alt=f"{lab} : entre {a} et {b} pannes sur {N['worn']}")
        text(sl, G(b) + 10 if b > a + 3 else G(b) + 12, y + 4, 90, 18, [f"{a} à {b}" if a != b else str(a)], size=13, font=HEAD, color="ink")
    text(sl, 48, 444, 864, 24, [[("Une usine a des milliers de pièces. ", {"color": "ink", "font": HEAD}), (f"Les agents regardent toutes les cinq minutes et ont appelé une personne {N['calls']} à {N['calls'] + 1} fois en dix semaines.", {"color": "ink"})]], size=14.5)
    text(sl, 48, 480, 864, 30, ["Simulation en temps réel d'usure (un roulement dure 30 à 46 jours), conditions difficiles. Premier chiffre : quelqu'un entend toujours le dernier jour de la pièce. Second : personne ne l'entend."], size=10.5, color="dim")
    notes(sl, f"L'objection la plus juste : un bon technicien la trouve quand même. Vous avez raison, et nous l'avons calculé. Celui qui regarde chaque pièce chaque jour en rate très peu : {N['day'][0]} à {N['day'][1]} sur {N['worn']}. Mais une fois par semaine : {N['week'][0]} à {N['week'][1]}. Avec nos agents et un seul regard par semaine : {N['agents'][0]} à {N['agents'][1]}. Une usine a des milliers de pièces, et personne ne les regarde toutes chaque jour. (25 secondes)")

    # 8 ─ checked and not checked
    sl = new(8, "La preuve")
    rail(sl, 3, 8, total)
    title(sl, "Ce qui est vérifié sur de vraies mesures, et ce qui ne l'est pas encore.")
    ok = [("0,7 %", "d'écart entre notre formule et de vrais roulements abîmés (université Case Western)"), ("4 s", "pour entendre la différence entre un bon roulement et un roulement abîmé, trois fois sur trois"),
          ("3ᵉ passe", "sur une vraie fraiseuse (UC Berkeley) : usure remarquée, l'outil était usé à la 11ᵉ. Sur un second outil : pas mieux qu'un seuil")]
    text(sl, 48, 136, 500, 20, ["Vérifié sur des mesures publiques"], size=16, font=HEAD, color="ink")
    box(sl, 48, 162, 500, 1.5, fill="ok")
    for k, (n, lab) in enumerate(ok):
        text(sl, 48, 178 + k * 88, 150, 50, [n], size=32, font=HEAD, color="ink")
        text(sl, 206, 182 + k * 88, 342, 66, [lab], size=13.5, line=1.08, color="ink")
    text(sl, 592, 136, 320, 20, ["Pas encore"], size=16, font=HEAD, color="ink")
    box(sl, 592, 162, 320, 1.5, fill="warn")
    text(sl, 592, 178, 320, 270, [[("Un vrai automate. ", {"color": "ink", "font": HEAD}), "La liaison OPC UA est réelle, l'automate de l'autre côté est simulé."],
                                  [("Un vrai SAP. ", {"color": "ink", "font": HEAD}), "Les ordres de travail sont partis vers notre propre imitation."],
                                  [("Une vraie usine. ", {"color": "ink", "font": HEAD}), "Les économies ne sont pas prouvées."]], size=13.5, after=12, line=1.08)
    box(sl, 48, 452, 864, 44, fill="brand", opacity=0.07, radius=3)
    text(sl, 64, 465, 832, 20, [[("C'est exactement ce que le pilote doit mesurer. ", {"color": "ink", "font": HEAD}), ("Pendant le pilote, RootTwin lit et ne commande rien.", {"color": "ink"})]], size=14)
    notes(sl, "Ce que nous avons vérifié sur de vraies mesures : la formule des roulements, à 0,7 % près. Notre oreille entend un roulement abîmé en quatre secondes. Sur une vraie fraiseuse, l'usure est remarquée à la troisième passe, l'outil était usé à la onzième. Sur un deuxième outil, nous n'étions pas meilleurs qu'un seuil, et nous le disons. Ce qui manque : un vrai automate, un vrai SAP, une vraie usine. C'est le rôle du pilote. SI L'ESSAI SUR UNE VRAIE MACHINE EST FAIT (docs/FIELD_KIT.md) : donner le résultat ici, bon ou mauvais. (30 secondes)")

    # 9 ─ your plant
    sl = new(9, "Votre usine")
    rail(sl, 4, 9, total)
    title(sl, "Vos machines sont différentes. Leurs pièces, non.")
    pic(sl, "ops_connect.jpg", 48, 128, 570, "Page Connecter : la liste de signaux d'un atelier de presses, en allemand, est devenue une ligne en 3D avec ses pièces reconnues")
    for k, (h3, body) in enumerate((("Une liste de signaux suffit", "Ici un atelier de presses, en allemand : 17 signaux lus, 14 compris sans aide."), ("L'usine se construit seule", "Postes, pièces, modèle 3D et agents. 20 pièces standard et leur physique."),
                                    ("Le reste vient d'Excel", "Stock, commandes, plan des équipes : les listes que vous avez déjà."), ("Rien à démonter", "OPC UA ou MQTT, en lecture. Tout peut rester sur site."))):
        picture_text(sl, 644, 130 + k * 82, 268, h3, body, 12)
    text(sl, 48, 470, 864, 30, ["Seule écriture possible vers un automate : une vitesse plus basse, si l'usine l'autorise. RootTwin reste hors de la chaîne de sécurité. Essayé avec nos propres automates et ERP simulés."], size=10.5, color="dim")
    notes(sl, "Et votre usine ? Vos machines sont différentes, leurs pièces, non : des roulements, des moteurs, des pompes. Donnez-nous la liste de vos signaux. Ici, un atelier de presses, en allemand. L'usine se construit : les postes, les pièces, la 3D, les agents. Le stock et le plan des équipes viennent d'Excel. En direct si le temps le permet : page Connecter, Atelier de presses. (25 secondes)")

    # 10 ─ model
    sl = new(10, "Le modèle")
    rail(sl, 5, 10, total)
    title(sl, "Six semaines sur une ligne. Si nous ne trouvons rien, pas d'abonnement.")
    offers = [("Pilote", "9 900 €", "une fois", "Une ligne, six semaines, en lecture seule. Les agents travaillent en silence à côté de l'équipe, puis on compare avec le journal."),
              ("Ligne", "450 €", "par ligne et par mois", "Les agents jour et nuit, des plans à approuver, des ordres de travail dans votre système."),
              ("Formation", "120 €", "par place et par an", "Chercher la panne, consigner, et jouer le même poste contre les agents. Sans machine à connecter.")]
    for k, (h, pr, per, body) in enumerate(offers):
        x = 48 + k * 288 + (22 if k else 0)
        if k:
            box(sl, 48 + k * 288, 136, 0.75, 176, fill="hair")
        text(sl, x, 134, 250, 180, [[(h, {"font": HEAD, "size": 16, "color": "brand"})], [(pr, {"font": HEAD, "size": 36, "color": "ink"})], [(per, {"size": 12, "color": "muted"})], [(body, {"color": "ink"})]], size=12.5, after=4, line=1.05)
    box(sl, 48, 328, 864, 0.75, fill="hair")
    text(sl, 48, 342, 420, 20, ["Quand la ligne est-elle payée ? Arrêt à éviter par an"], size=15, font=HEAD, color="ink")
    for k, (a, b) in enumerate((("300 € l'heure", "18 h : trop cher pour vous"), ("1 000 € l'heure", "5 h 24"), ("5 000 € l'heure", "65 min"), ("36 000 € l'heure", "9 min"))):
        y = 370 + k * 25
        text(sl, 48, y, 160, 18, [a], size=13)
        text(sl, 214, y, 230, 18, [b], size=13, font=HEAD, color="ink")
    text(sl, 500, 342, 412, 110, [[("Avec un intégrateur", {"font": HEAD, "size": 15, "color": "ink"})], "Il est déjà dans l'usine, il connaît les automates et il a la confiance du client. Le pilote est petit. La connexion, la sécurité, SAP et la formation viennent après."], size=13, line=1.1, after=4)
    text(sl, 48, 480, 864, 30, ["Prix : nos hypothèses, entre les prix publics de produits voisins (capteurs, suivi de machines, logiciels de maintenance). Aucun client ne les a encore vus. Un arrêt moyen dure 81 min (Siemens 2024). Détails : docs/BUSINESS_MODEL.md"], size=10.5, color="dim")
    notes(sl, "Le modèle est simple. Un pilote : une ligne, six semaines, en lecture seule, 9 900 euros. Ensuite 450 euros par ligne et par mois. Si une heure d'arrêt vous coûte 4 000 euros, un seul arrêt évité paie l'année. Si elle vous coûte 300 euros, nous sommes trop chers, et nous le dirons. Ces prix sont des hypothèses, placées entre ceux de produits voisins. Et si le pilote ne trouve rien, pas d'abonnement. Pour un intégrateur comme Capgemini, c'est une porte d'entrée : petite, mesurable, et tout le reste suit. (30 secondes)")

    # 11 ─ close
    sl = new(11, "Conclusion")
    pic(sl, "ops_hall.jpg", 0, -120, 960, "", plain=True, behind=True)
    fade(sl, 0, 0, 960, 540, ((0, 0.72), (0.5, 0.9), (1, 0.98)), 90)
    rail(sl, 6, 11, total)
    title(sl, "Le technicien garde ses mains, son jugement et son cadenas. L'agent lui donne du temps.", y=120, w=820, h=120, size=40)
    text(sl, 48, 300, 560, 90, [[("Une ligne, une équipe, six semaines.", {"font": HEAD, "size": 24, "color": "brand"})], [("C'est tout ce qu'il nous faut pour savoir si cela marche chez vous.", {"color": "ink"})]], size=16, after=4)
    text(sl, 48, 452, 500, 40, [[("Merci. ", {}), ("Vos questions ?", {"color": "muted"})]], size=28, font=HEAD, color="ink")
    pic(sl, "qr.png", 772, 340, 140, "Code QR vers la salle de contrôle en ligne : team3musketeers.github.io/RootTwin/?ops&lang=fr", plain=True)
    text(sl, 712, 486, 200, 16, ["Prenez un poste vous-même"], size=12, color="ink", align=3)
    notes(sl, "Le technicien garde ses mains, son jugement et son cadenas. L'agent lui donne du temps. Donnez-nous une ligne, une équipe et six semaines. Le code ouvre la salle de contrôle : prenez un poste vous-même. Merci. (15 secondes)")

    # ---- annexes: only when somebody asks
    def annex(sl):
        rail(sl, 6, "Annexe", None)

    # 12 ─ training
    sl = new(12, "Annexes")
    annex(sl)
    title(sl, "Se former : l'usine 3D, où l'on peut casser sans rien casser.")
    pic(sl, "bench.jpg", 48, 128, 520, "Banc de réparation : capots et engrenages posés sur le chariot, bac à rebut rouge, caisse de pièces neuves")
    text(sl, 48, 428, 520, 40, [[("Banc de réparation. ", {"color": "ink", "font": HEAD}), ("Consignation d'abord, puis démontage, pièce neuve, remontage dans l'ordre et essai.", {})]], size=12, line=1.1)
    pic(sl, "thermal_crop.jpg", 592, 128, 320, "Caméra thermique : le roulement apparaît orange, plus chaud que les pièces voisines")
    text(sl, 592, 268, 320, 34, [[("Mesurer. ", {"color": "ink", "font": HEAD}), ("Caméra thermique, vibromètre, multimètre.", {})]], size=12, line=1.1)
    pic(sl, "game_crop.jpg", 592, 306, 320, "Mode jeu : ordre de travail issu d'une alerte précoce, budget de 1 000 euros")
    text(sl, 592, 446, 320, 40, [[("Jouer. ", {"color": "ink", "font": HEAD}), ("Un poste de 8 h en 8 min, avec budget et score.", {})]], size=12, line=1.1)
    notes(sl, "Annexe, si l'on demande la formation ou l'usine 3D de la demi-finale. Page d'accueil sans paramètre : l'usine complète, le banc de réparation, le mode jeu.")

    # 13 ─ architecture
    sl = new(13, "Annexes")
    annex(sl)
    title(sl, "Comment c'est construit.")
    ox, oy = 48, 134
    cols4 = [("L'usine", [("Automate", "OPC UA ou MQTT, en lecture"), ("Listes", "stock, commandes, équipes : Excel, CSV"), ("Fichier d'usine", "postes, pièces, signaux : JSON")]),
             ("Le serveur, sur site", [("Six agents", "TypeScript, les mêmes dans le jeu et en direct"), ("Jumeau", "le même simulateur essaie les plans"), ("Journal", "chaque décision ; une modification se voit")]),
             ("Les personnes", [("Directeur", "autonomie des agents, bilan"), ("Responsable", "plans, prix, approbation"), ("Technicien", "mesure, consignation, rapport, sur téléphone")]),
             ("Ce qui repart", [("Ordre de travail", "SAP, Maximo, MaintainX, Limble, Atlas"), ("Vitesse réduite", "seulement si l'usine l'autorise"), ("Mots", "un modèle de langue, si on le veut")])]
    for k, (h, ns) in enumerate(cols4):
        x = ox + k * 220
        text(sl, x, oy, 204, 18, [h], size=14, font=HEAD, color="muted")
        for j, (a, b) in enumerate(ns):
            y = oy + 28 + j * 76
            box(sl, x, y, 204, 64, fill="panel", line="hair", radius=3)
            text(sl, x + 12, y + 9, 182, 50, [[(a, {"font": HEAD, "size": 14, "color": "ink"})], b], size=10.5, line=1.03, after=1)
        if k < 3:
            arrow(sl, x + 206, oy + 136, x + 218, oy + 136)
    text(sl, 48, 404, 864, 80, [[("Tourne sur un portable, sans internet. ", {"color": "ink", "font": HEAD}), "Même code dans la page, en ligne et sur le serveur, donc les mêmes chiffres. Après chaque changement, GitHub rejoue les tests, recalcule les chiffres de la simulation, ouvre chaque page dans un vrai navigateur et lance le programme sur un ordinateur neuf."],
                                "React, Three.js, TypeScript ; Python, FastAPI, asyncua, TimescaleDB pour l'usine 3D."], size=12.5, after=8, line=1.1)
    notes(sl, "Annexe technique. Le point important : les agents du jeu et ceux de la page en direct sont le même code. Les ordres de travail et l'automate ont été essayés avec nos propres imitations seulement.")

    # 14 ─ what we tried and dropped
    sl = new(14, "Annexes")
    annex(sl)
    title(sl, "Apprentissage par renforcement : essayé, battu, écarté.")
    chart(sl, 40, 140, 530, 326, "Arrêt moyen de la ligne par poste de 8 h (minutes)", ["Conditionnelle", "Préventive", "Corrective", "Agent PPO", "OR-Tools"], [("Minutes d'arrêt", (157.0, 158.5, 159.6, 181.7, 181.9), "dim")], 200, 50,
          "Arrêt moyen par poste en minutes, dans l'usine 3D. Conditionnelle 157,0 ; préventive 158,5 ; corrective 159,6 ; agent PPO 181,7 ; planning OR-Tools 181,9", "Graphique arrêt par stratégie")
    text(sl, 590, 150, 322, 300, [[("L'agent PPO", {"color": "ink", "font": HEAD}), " arrête la ligne 14 % de plus qu'une équipe qui attend la panne. Une règle simple, déclenchée par les capteurs, fait mieux que lui."],
                                  [("Notre conclusion. ", {"color": "ink", "font": HEAD}), "Une décision dans une usine doit pouvoir s'expliquer et se vérifier. Les agents de la salle de contrôle simulent chaque plan, montrent son prix, et une personne approuve."],
                                  [("Pourquoi le montrer ? ", {"color": "ink", "font": HEAD}), "Parce que nous avons mesuré avant de choisir."]], size=13.5, after=12, line=1.1)
    text(sl, 48, 476, 864, 16, ["100 postes simulés identiques par stratégie, jamais vus à l'entraînement, dans l'usine 3D. Ce n'est pas la même simulation que la diapositive 6."], size=10.5, color="dim")
    notes(sl, "Annexe, si l'on demande pourquoi pas de reinforcement learning. Nous l'avons entraîné et mesuré : 14 % d'arrêt en plus que la stratégie corrective. Alors il ne décide pas. Attention : cette simulation est celle de l'usine 3D, les chiffres ne se comparent pas à ceux de la diapositive 6.")

    sections(pres, secs)
    return slides


# ---------------------------------------------------------------- the same slides for a browser
PAGE = """<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>RootTwin : présentation au jury</title>
<!-- written by build_pptx.py: change the slides there -->
<style>
  * { box-sizing: border-box; }
  html, body { height: 100%; margin: 0; background: #0d0f12; overflow: hidden; }
  section { position: absolute; left: 50%; top: 50%; width: 960px; height: 540px; background: #15181d; overflow: hidden; visibility: hidden; transform-origin: 0 0; }
  section.on { visibility: visible; }
  section > div { position: absolute; }
  .t { white-space: pre-wrap; }
  img, svg { display: block; width: 100%; height: 100%; }
  #notes { position: fixed; inset: auto 0 0; max-height: 40vh; overflow: auto; background: rgb(13 15 18 / .96); border-top: 1px solid #3a4049; padding: 18px 28px 22px; color: #e9ecef; font: 17px/1.5 Bahnschrift, "Segoe UI", Arial, sans-serif; }
  #hint { position: fixed; right: 14px; bottom: 10px; margin: 0; font: 13px Bahnschrift, "Segoe UI", Arial, sans-serif; color: #808999; transition: opacity .6s; }
  @media print { @page { size: 960px 540px; margin: 0; } html, body { overflow: visible; height: auto; } section { position: relative; left: 0; top: 0; transform: none !important; visibility: visible; break-after: page; } #notes, #hint { display: none !important; } }
</style>
</head>
<body>
SLIDES
<div id="notes" hidden></div>
<p id="hint">Flèches : diapositives. N : notes. F : plein écran.</p>
<script>
  const notes = NOTES, all = [...document.querySelectorAll("section")], box = document.getElementById("notes"), hint = document.getElementById("hint");
  let at = 0;
  const show = (n) => { at = Math.min(all.length - 1, Math.max(0, n)); all.forEach((s, i) => s.classList.toggle("on", i === at)); box.textContent = notes[at]; history.replaceState(null, "", "#" + (at + 1)); };
  const fit = () => { const k = Math.min(innerWidth / 960, innerHeight / 540); all.forEach((s) => { s.style.transform = `scale(${k}) translate(-50%, -50%)`; }); };
  addEventListener("resize", fit);
  addEventListener("keydown", (e) => {
    if (["ArrowRight", "PageDown", " ", "Enter"].includes(e.key)) show(at + 1); else if (["ArrowLeft", "PageUp", "Backspace"].includes(e.key)) show(at - 1);
    else if (e.key === "Home") show(0); else if (e.key === "End") show(all.length - 1); else if (e.key.toLowerCase() === "n") box.hidden = !box.hidden;
    else if (e.key.toLowerCase() === "f") document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen(); else return;
    e.preventDefault(); hint.style.opacity = 0;
  });
  addEventListener("click", (e) => { if (!box.contains(e.target)) show(at + (e.clientX < innerWidth / 3 ? -1 : 1)); });
  fit(); show((+location.hash.slice(1) || 1) - 1);
</script>
</body>
</html>
"""


def web(slides):
    body = "\n".join(f'<section aria-label="{html.escape(s.title)}">\n' + "\n".join(s.h) + "\n</section>" for s in slides)
    with open(os.path.join(BASE, "RootTwin_presentation.html"), "w", encoding="utf-8", newline="\n") as f:
        f.write(PAGE.replace("SLIDES", body).replace("NOTES", json.dumps([s.notes for s in slides], ensure_ascii=False).replace("</", "<\\/")))


if __name__ == "__main__":
    sys.exit(build())
