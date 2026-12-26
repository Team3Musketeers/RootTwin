"""Build RootTwin_presentation.pptx with PowerPoint itself (COM automation, Windows + Office).

Native PowerPoint objects throughout: theme colours and fonts, the "Title Only" layout's title
placeholder on every slide, sections, native charts (editable data), speaker notes, alt text.
Run:  python presentation/build_pptx.py        (writes the .pptx and slide PNGs in presentation/render/)
"""
import os
import sys

import pythoncom
import win32com.client

BASE = os.path.dirname(os.path.abspath(__file__))
IMG = os.path.join(BASE, "img")
OUT = os.path.join(BASE, "RootTwin_presentation.pptx")
RENDER = os.path.join(BASE, "render")

# Same tokens as the app (frontend/src/index.css)
C = dict(bg="15181D", panel="1D2128", raised="262B33", line="3A4049", hair="2A2F37",
         ink="E9ECEF", muted="A0A8B5", dim="808999",
         brand="F5C400", alarm="F0565B", warn="F0A020", ok="30A46C", sel="4C8FF5",
         sa="C29200", sb="5B84CC")
HEAD = "Bahnschrift SemiBold SemiConden"
BODY = "Bahnschrift"
TRUE, FALSE = -1, 0
STEPS = ["Problème", "Solution", "IA", "Technique", "Impact"]


def rgb(h):
    h = C.get(h, h)
    return int(h[0:2], 16) + (int(h[2:4], 16) << 8) + (int(h[4:6], 16) << 16)


# ---------------------------------------------------------------- helpers
def set_adj(shape, value):
    """Adjustments.Item(1) = value (a parameterised property put, which dynamic dispatch cannot do)."""
    adj = shape.Adjustments
    adj._oleobj_.Invoke(adj._oleobj_.GetIDsOfNames("Item"), 0, pythoncom.DISPATCH_PROPERTYPUT, False, 1, value)


def text(sl, x, y, w, h, paras, size=12, color="muted", font=BODY, bold=False, align=1, anchor=1,
         after=0, line=1.0, name=None, autosize=False, wrap=True, numbered=False, indent=24):
    """paras: list of paragraphs; a paragraph is a str or a list of runs (str or (str, style))."""
    shp = sl.Shapes.AddTextbox(1, x, y, w, h)
    tf = shp.TextFrame2
    tf.MarginLeft = tf.MarginRight = tf.MarginTop = tf.MarginBottom = 0
    tf.WordWrap = TRUE if wrap else FALSE
    tf.AutoSize = 1 if autosize else 0
    tf.VerticalAnchor = anchor
    full, spans = "", []
    for i, p in enumerate(paras):
        for r in ([p] if isinstance(p, (str, tuple)) else p):
            t, st = (r, {}) if isinstance(r, str) else r
            spans.append((len(full) + 1, len(t), st))
            full += t
        if i < len(paras) - 1:
            full += "\r"
    tr = tf.TextRange
    tr.Text = full
    tr.Font.Name, tr.Font.Size, tr.Font.Bold = font, size, TRUE if bold else FALSE
    tr.Font.Fill.ForeColor.RGB = rgb(color)
    pf = tr.ParagraphFormat
    pf.Alignment, pf.SpaceAfter = align, after
    pf.LineRuleWithin, pf.SpaceWithin = TRUE, line
    if numbered:
        pf.Bullet.Visible = TRUE
        pf.Bullet.Type = 2                      # msoBulletNumbered
        pf.Bullet.Style = 13                    # msoBulletArabicPlain
        pf.Bullet.UseTextColor = FALSE
        pf.Bullet.UseTextFont = FALSE
        pf.Bullet.Font.Fill.ForeColor.RGB = rgb("brand")
        pf.Bullet.Font.Name = HEAD
        pf.LeftIndent, pf.FirstLineIndent = indent, -indent
    for start, ln, st in spans:
        if not st or not ln:
            continue
        c = shp.TextFrame.TextRange.Characters(start, ln)     # TextRange2.Characters fails over COM
        if "font" in st:
            c.Font.Name = st["font"]
        if "size" in st:
            c.Font.Size = st["size"]
        if "color" in st:
            c.Font.Color.RGB = rgb(st["color"])
        if "bold" in st:
            c.Font.Bold = TRUE if st["bold"] else FALSE
    if name:
        shp.Name = name
    return shp


def box(sl, x, y, w, h, fill=None, line=None, lw=0.75, kind=1, radius=None, transp=0.0, dash=False, name=None):
    s = sl.Shapes.AddShape(kind, x, y, w, h)
    if fill:
        s.Fill.Visible = TRUE
        s.Fill.Solid()
        s.Fill.ForeColor.RGB = rgb(fill)
        s.Fill.Transparency = transp
    else:
        s.Fill.Visible = FALSE
    if line:
        s.Line.Visible = TRUE
        s.Line.ForeColor.RGB = rgb(line)
        s.Line.Weight = lw
        if dash:
            s.Line.DashStyle = 4
    else:
        s.Line.Visible = FALSE
    if radius is not None and kind == 5:
        set_adj(s, min(0.5, radius / min(w, h)))
    s.Shadow.Visible = FALSE
    if name:
        s.Name = name
    return s


def arrow(sl, x1, y1, x2, y2, color="dim", w=1.5):
    ln = sl.Shapes.AddLine(x1, y1, x2, y2)
    ln.Line.ForeColor.RGB = rgb(color)
    ln.Line.Weight = w
    ln.Line.EndArrowheadStyle = 2
    ln.Line.EndArrowheadLength = 2
    ln.Line.EndArrowheadWidth = 2
    return ln


def pic(sl, f, x, y, w, alt, rounded=True, border=True, h=None):
    s = sl.Shapes.AddPicture(os.path.join(IMG, f), FALSE, TRUE, x, y)
    s.LockAspectRatio = TRUE
    s.Width = w
    if h:
        s.LockAspectRatio = FALSE
        s.Height = h
    s.Left, s.Top = x, y
    if rounded:
        try:
            s.AutoShapeType = 5
            set_adj(s, 3 / min(s.Width, s.Height))
        except Exception:
            pass
    if border:
        s.Line.Visible = TRUE
        s.Line.ForeColor.RGB = rgb("line")
        s.Line.Weight = 0.75
    s.AlternativeText = alt
    return s


def bleed(sl, f, alt=""):
    s = sl.Shapes.AddPicture(os.path.join(IMG, f), FALSE, TRUE, 0, 0, 960, 540)
    s.AlternativeText = alt
    if not alt:
        try:
            s.Decorative = TRUE                   # shades and repeated photos: skipped by screen readers
        except Exception:
            pass
    s.ZOrder(1)                                   # behind the layout's title placeholder
    return s


def rail(sl, step, idx, total):
    names = []
    t = sl.Shapes.AddPicture(os.path.join(IMG, "tile.png"), FALSE, TRUE, 48, 24, 14, 14)
    t.AlternativeText = "Logo RootTwin"
    names.append(t.Name)
    names.append(text(sl, 67, 22.5, 70, 16, [[("Root", {"color": "ink"}), ("Twin", {"color": "muted"})]],
                      size=12, font=HEAD, autosize=True, wrap=False).Name)
    x = 150
    for k, label in enumerate(STEPS, start=1):
        col = "ink" if k == step else ("muted" if k < step else "dim")
        tb = text(sl, x, 23.5, 80, 14, [label], size=11, font=HEAD if k == step else BODY, color=col, autosize=True, wrap=False)
        names.append(tb.Name)
        if k == step:
            names.append(box(sl, x, 41, tb.Width, 1.5, fill="brand").Name)
        x += tb.Width + 18
    names.append(text(sl, 812, 23.5, 100, 14, [f"{idx} / {total}"], size=11, color="dim", align=3).Name)
    g = sl.Shapes.Range(names).Group()
    g.Name = "Plan"


def title(sl, s, x=48, y=66, w=864, h=80, size=None):
    ph = sl.Shapes.Placeholders(1)
    ph.TextFrame2.TextRange.Text = s
    ph.Left, ph.Top, ph.Width, ph.Height = x, y, w, h
    if size:
        ph.TextFrame2.TextRange.Font.Size = size
    return ph


def notes(sl, s):
    sl.NotesPage.Shapes.Placeholders(2).TextFrame.TextRange.Text = s


def chart_base(ch):
    ch.ChartArea.Format.Fill.Visible = FALSE
    ch.ChartArea.Format.Line.Visible = FALSE
    ch.PlotArea.Format.Fill.Visible = FALSE
    f = ch.ChartArea.Format.TextFrame2.TextRange.Font
    f.Name = BODY
    f.Fill.ForeColor.RGB = rgb("muted")


def fill_data(ch, rows, fmt=None):
    cd = ch.ChartData
    try:
        cd.ActivateChartDataWindow()
    except Exception:
        cd.Activate()
    wb = cd.Workbook
    ws = wb.Worksheets(1)
    ws.Range("A1:E12").ClearContents()
    n, m = len(rows), len(rows[0])
    rng = f"A1:{'ABCDE'[m - 1]}{n}"
    ws.Range(rng).Value = rows
    if ws.ListObjects.Count:                       # older chart sheets hold the data in a table
        ws.ListObjects(1).Resize(ws.Range(rng))
    for r_, f_ in (fmt or {}).items():
        ws.Range(r_).NumberFormat = f_            # English codes over COM, displayed in the user's locale
    ch.SetSourceData(f"='{ws.Name}'!$A$1:${'ABCDE'[m - 1]}${n}", 2)
    wb.Close()


def axis_style(ax, color="dim", size=10, grid=True, line=False):
    ax.TickLabels.Font.Size = size
    ax.TickLabels.Font.Color = rgb(color)
    ax.Format.Line.Visible = TRUE if line else FALSE
    if line:
        ax.Format.Line.ForeColor.RGB = rgb("line")
    ax.HasMajorGridlines = grid
    if grid:
        ax.MajorGridlines.Format.Line.ForeColor.RGB = rgb("hair")
        ax.MajorGridlines.Format.Line.Weight = 0.75


# ---------------------------------------------------------------- build
def build():
    app = win32com.client.gencache.EnsureDispatch("PowerPoint.Application")   # early binding: steadier than dynamic dispatch
    pres = app.Presentations.Add(TRUE)            # native charts need a document window
    try:
        app.WindowState = 2                       # minimised
    except Exception:
        pass
    try:
        fill_deck(pres)
    finally:
        pres.Saved = TRUE
        pres.Close()


def fill_deck(pres):
    pres.PageSetup.SlideWidth, pres.PageSetup.SlideHeight = 960, 540

    # theme: dk1 carries the light text colour and lt1 the dark background, so new text and
    # new slides added in PowerPoint come out readable on this dark deck
    theme = pres.SlideMaster.Theme
    scheme = theme.ThemeColorScheme
    for i, h in enumerate(["E9ECEF", "15181D", "A0A8B5", "1D2128", "F5C400", "C29200",
                           "5B84CC", "F0565B", "F0A020", "30A46C", "4C8FF5", "A0A8B5"], start=1):
        scheme.Colors(i).RGB = rgb(h)
    theme.ThemeFontScheme.MajorFont(1).Name = HEAD
    theme.ThemeFontScheme.MinorFont(1).Name = BODY
    master = pres.SlideMaster
    master.Background.Fill.Solid()
    master.Background.Fill.ForeColor.RGB = rgb("bg")

    layouts = master.CustomLayouts
    title_only = next((layouts(i) for i in range(1, layouts.Count + 1)
                       if layouts(i).Name in ("Title Only", "Titre seul")), layouts(6))
    for shp in [s for s in master.Shapes] + [s for s in title_only.Shapes]:
        if shp.Type == 14 and shp.PlaceholderFormat.Type in (1, 3):     # title placeholders
            tf = shp.TextFrame2
            tf.MarginLeft = tf.MarginRight = tf.MarginTop = tf.MarginBottom = 0
            tf.VerticalAnchor = 1
            tf.WordWrap = TRUE
            tf.AutoSize = 0
            r = tf.TextRange
            r.Font.Name, r.Font.Size, r.Font.Bold = HEAD, 32, FALSE
            r.Font.Fill.ForeColor.RGB = rgb("ink")
            r.ParagraphFormat.Alignment = 1
            r.ParagraphFormat.LineRuleWithin, r.ParagraphFormat.SpaceWithin = TRUE, 0.95
            shp.Left, shp.Top, shp.Width, shp.Height = 48, 66, 864, 80

    total = 11
    secs = {}

    def new(idx, section):
        sl = pres.Slides.AddSlide(idx, title_only)
        if section not in secs:
            secs[section] = idx
        return sl

    # 1 ─ title
    sl = new(1, "Ouverture")
    bleed(sl, "shade_left.png")                   # each bleed goes to the back: shade first, photo under it
    bleed(sl, "hero3_169.jpg", "Vue 3D de la ligne dans RootTwin : convoyeur, centre d'usinage CNC, presse et cellule de soudage robotisée")
    t = sl.Shapes.AddPicture(os.path.join(IMG, "tile.png"), FALSE, TRUE, 60, 120, 59, 59)
    t.AlternativeText = "Logo RootTwin"
    ph = title(sl, "RootTwin", x=134, y=110, w=420, h=80, size=75)
    ph.TextFrame.TextRange.Characters(5, 4).Font.Color.RGB = rgb("muted")
    text(sl, 60, 220, 440, 70, ["Voir la panne venir, la comprendre,la réparer en sécurité."], size=28, font=HEAD, color="ink", line=0.95)
    text(sl, 60, 296, 380, 40, ["Le jumeau numérique 3D d'une ligne de production, avec une IA de maintenance qui détecte, explique et guide la réparation."], size=13, line=1.1)
    text(sl, 60, 462, 400, 34, ["Hackathon Capgemini, décembre 2026", "Équipe Team3Musketeers : 3 personnes, 13 jours"], size=11, line=1.1)
    notes(sl, "Bonjour. Nous sommes Team3Musketeers. En une phrase : RootTwin permet à une usine de voir une panne arriver, de comprendre d'où elle vient et de la réparer en sécurité, et permet aux techniciens de s'y entraîner avant qu'elle n'arrive. Tout ce que vous allez voir est une vraie capture de notre application.")

    # 2 ─ problem
    sl = new(2, "Problème")
    rail(sl, 1, 2, total)
    title(sl, "Une machine tombe en panne, toute la ligne s'arrête.")
    text(sl, 48, 160, 280, 80, [[("11", {}), (" %", {"size": 38, "color": "muted"})]], size=75, font=HEAD, color="ink", line=0.9)
    text(sl, 48, 245, 280, 60, ["du chiffre d'affaires des 500 plus grands industriels part en arrêts non planifiés, soit près de 1 400 milliards de dollars par an."], size=13, color="ink", line=1.1)
    text(sl, 48, 312, 280, 14, ["Source : Siemens, The True Cost of Downtime 2024"], size=9.5, color="dim")
    pains = [("La panne se propage", "Sur une ligne en série, l'amont se bloque et l'aval manque de pièces : on perd la production de toute la ligne, pas d'une seule machine."),
             ("Une alerte ne dit pas quoi faire", "Le technicien doit encore trouver la cause racine, choisir qui intervient et appliquer la consignation avant de toucher la machine."),
             ("On ne s'entraîne pas sur une vraie panne", "Impossible de casser une machine pour former les nouveaux techniciens.")]
    y = 165
    for h3, body in pains:
        box(sl, 380, y, 1.5, 58 if len(body) > 90 else 40, fill="line")
        text(sl, 394, y, 518, 62, [[(h3, {"font": HEAD, "size": 17, "color": "ink"})], body], size=12, line=1.05, after=2)
        y += 74 if len(body) > 90 else 56
    stations = [("Vision", "Bloquée", "warn"), ("Usinage CNC", "Bloquée", "warn"), ("Presse", "En panne", "alarm"),
                ("Soudage", "Attend des pièces", "warn"), ("Palettisation", "Attend des pièces", "warn")]
    for k, (nm, st, lv) in enumerate(stations):
        x = 48 + k * 181.5
        if lv == "alarm":
            box(sl, x, 410, 138, 60, fill="alarm", transp=0.86, line="alarm", lw=1.5, kind=5, radius=3)
            box(sl, x + 12, 447.5, 8, 8, fill="alarm")
        else:
            box(sl, x, 410, 138, 60, fill="panel", line="warn", lw=1, kind=5, radius=3)
            box(sl, x + 11, 446.5, 10, 9, fill="warn", kind=7)
        text(sl, x + 12, 418, 120, 20, [nm], size=16, font=HEAD, color="ink")
        text(sl, x + 27, 444, 110, 14, [st], size=11, color="ink" if lv == "alarm" else "muted", bold=lv == "alarm")
        if k < 4:
            arrow(sl, x + 142, 440, x + 177, 440)
    text(sl, 48, 482, 200, 14, ["Sens des pièces"], size=10, color="dim")
    notes(sl, "Le problème. Une ligne de production est en série : quand la presse tombe en panne, la vision et le CNC en amont se bloquent, le soudage et la palettisation en aval n'ont plus de pièces. Selon Siemens, les arrêts non planifiés coûtent 11 % du chiffre d'affaires des 500 plus grands industriels. Les outils de maintenance prédictive lèvent des alertes, mais ne disent pas d'où vient la panne, qui doit intervenir, ni comment le faire en sécurité. Et on ne peut pas casser une machine pour former les gens.")

    # 3 ─ solution
    sl = new(3, "Solution")
    rail(sl, 2, 3, total)
    title(sl, "RootTwin : toute la ligne en 3D, surveillée par une IA de maintenance.")
    steps = [("Détecter", "l'anomalie, avant l'arrêt"), ("Expliquer", "quels capteurs, quelle panne probable"),
             ("Diagnostiquer", "la cause racine, sur toute la ligne"), ("Décider", "qui intervient, et quand"),
             ("Réparer", "guidé pas à pas, consignation comprise")]
    text(sl, 48, 165, 280, 270, [[(v, {"font": HEAD, "size": 19, "color": "ink"}), ("\v" + d, {})] for v, d in steps],
         size=12, color="muted", after=9, line=1.0, numbered=True, indent=26)
    pic(sl, "hero2_clean.jpg", 350, 165, 562, "Vue d'ensemble de la ligne : vision, CNC, presse, cellule de soudage, palettisation, robots mobiles et passerelle")
    text(sl, 350, 432, 562, 34, ["Le jumeau tourne en temps réel : 11 machines, 3 robots mobiles, pièces et opérateurs. Le même modèle de ligne sert à la démo, à l'entraînement de l'IA et au mode jeu."], size=11, line=1.1)
    notes(sl, "La solution : RootTwin, un jumeau numérique 3D de toute la ligne, branché sur une chaîne d'IA de maintenance. Cinq étapes : détecter l'anomalie avant l'arrêt, expliquer quels capteurs la déclenchent, trouver la cause racine sur toute la ligne, décider qui intervient et quand, puis guider la réparation pas à pas, consignation comprise. Le même modèle sert à la démo, à l'IA et à la formation.")

    # 4 ─ alarm to part
    sl = new(4, "Solution")
    rail(sl, 2, 4, total)
    title(sl, "De l'alarme à la pièce fautive, en un clic.")
    pic(sl, "annunciator.jpg", 48, 150, 650, "Barre d'état : 1 alarme, 1 nouvelle ; le poste PRS (presse) est allumé en rouge", rounded=False)
    text(sl, 720, 145, 192, 46, ["L'annonciateur reprend les codes des salles de contrôle (ISA-101, ISA-18.2) : seul l'anormal est en couleur."], size=10.5, line=1.05)
    pic(sl, "locate.jpg", 48, 215, 520, "La presse isolée et éclatée ; le roulement d'entrée PRS-0270 est entouré en rouge")
    callouts = [("L'alarme s'allume", "Le poste PRS clignote en rouge tant que personne ne l'a acquittée."),
                ("« Localiser »", "La caméra vole jusqu'à la presse, l'isole du reste de l'usine et l'éclate pièce par pièce."),
                ("La pièce fautive en rouge", "Roulement d'entrée PRS-0270, avec ses mesures en direct et la consigne de maintenance.")]
    text(sl, 605, 220, 307, 270, [[(h, {"font": HEAD, "size": 16, "color": "ink"}), ("\v" + d, {})] for h, d in callouts],
         size=11.5, after=14, line=1.05, numbered=True, indent=26)
    notes(sl, "Ce que voit l'opérateur. En haut, l'annonciateur : comme dans une salle de contrôle, seul ce qui est anormal est en couleur. La presse clignote en rouge. Un clic sur « Localiser » : la caméra vole jusqu'à la presse, l'isole, l'éclate, et le roulement fautif apparaît en rouge avec ses mesures.")

    # 5 ─ measure, repair, train
    sl = new(5, "Solution")
    rail(sl, 2, 5, total)
    title(sl, "Mesurer, réparer en sécurité, et s'entraîner.")
    pic(sl, "bench.jpg", 48, 145, 520, "Banc de réparation : capots et engrenages posés sur le chariot, bac à rebut rouge, caisse de pièces neuves")
    text(sl, 48, 421, 520, 34, [[("Banc de réparation. ", {"color": "ink", "font": HEAD}), ("Consignation en 4 étapes, puis démontage : les capots vont sur le chariot, la pièce usée à la benne, la neuve sort de la caisse.", {})]], size=10.5, line=1.1)
    pic(sl, "thermal_crop.jpg", 592, 145, 320, "Caméra thermique : le roulement apparaît orange, plus chaud que les pièces voisines")
    text(sl, 592, 284, 320, 34, [[("Diagnostic par la mesure. ", {"color": "ink", "font": HEAD}), ("Caméra thermique, vibromètre, multimètre : le roulement chauffe à 104 °C.", {})]], size=10.5, line=1.1)
    pic(sl, "game_crop.jpg", 592, 326, 320, "Mode jeu : ordre de travail WO-0001 issu d'une alerte précoce de l'IA, budget de 1 000 euros")
    text(sl, 592, 465, 320, 34, [[("Mode jeu. ", {"color": "ink", "font": HEAD}), ("8 h de poste en 8 min : les alertes précoces de l'IA deviennent des ordres de travail, avec budget et score.", {})]], size=10.5, line=1.1)
    notes(sl, "Ensuite, le technicien mesure : caméra thermique, vibromètre, multimètre. Ici le roulement chauffe à 104 degrés. Le banc de réparation impose la consignation en quatre étapes avant le démontage ; sauter la consignation coûte 500 euros dans le jeu. Et en mode jeu, un poste de 8 heures dure 8 minutes : les alertes précoces de l'IA deviennent des ordres de travail, avec un budget et un score comparé à celui de l'IA.")

    # 6 ─ agents
    sl = new(6, "IA")
    rail(sl, 3, 6, total)
    title(sl, "Des agents IA qui perçoivent, raisonnent et agissent, sous le contrôle du technicien.")
    text(sl, 48, 168, 560, 14, [[("Entrée : ", {}), ("capteurs de la ligne", {"color": "ink", "font": HEAD}), (" (vibration, température, courant, pression) via MQTT", {})]], size=11)
    text(sl, 612, 168, 300, 14, [[("Sortie : ", {}), ("commandes sur la ligne", {"color": "ink", "font": HEAD})]], size=11, align=3)
    agents = [("Détecteur", "Repère l'anomalie avant l'arrêt et estime la durée de vie restante.", "Isolation Forest, autoencodeur, LSTM et TCN"),
              ("Explicateur", "Dit quels capteurs ont déclenché l'alerte et quelles pannes sont candidates.", "SHAP, signatures de pannes, classifieur TCN"),
              ("Diagnostic", "Trouve la cause racine et sépare la panne de ses conséquences.", "Graphe de propagation, réseau bayésien"),
              ("Copilote", "Donne la procédure de réparation, consignation en premier, avec ses sources.", "LLM Claude et RAG sur 11 manuels ; « pas de source, pas de réponse »"),
              ("Planificateur", "Choisit qui intervient et quand, puis envoie l'ordre sur la ligne.", "Règles, OR-Tools CP-SAT, apprentissage par renforcement (PPO)")]
    cw = (864 - 4 * 11) / 5
    for k, (nm, does, how) in enumerate(agents):
        x = 48 + k * (cw + 11)
        box(sl, x, 200, cw, 168, fill="panel", line="hair", kind=5, radius=3)
        text(sl, x + 12, 212, cw - 24, 150, [[(f"Agent {k + 1}", {"font": HEAD, "size": 11, "color": "brand"})],
                                             [(nm, {"font": HEAD, "size": 18, "color": "ink"})],
                                             [(does, {"color": "ink"})], [(how, {"size": 10, "color": "dim"})]],
             size=12, after=5, line=1.05)
        if k < 4:
            arrow(sl, x + cw + 1, 226, x + cw + 10, 226, w=1.25)
    box(sl, 48, 392, 864, 62, fill="brand", transp=0.93, kind=5, radius=3)
    p = sl.Shapes.AddPicture(os.path.join(IMG, "person.png"), FALSE, TRUE, 63, 407, 32, 32)
    p.AlternativeText = "Icône : technicien"
    text(sl, 110, 404, 785, 44, [[("Humain dans la boucle : le technicien voit pourquoi l'IA alerte, valide chaque intervention et applique la consignation. ", {"color": "ink"}),
                                  ("Chaque agent publie un résultat expliqué que le suivant réutilise ; le planificateur agit avec les mêmes commandes que l'opérateur.", {})]],
         size=12.5, line=1.05)
    notes(sl, "L'IA. Nous avons construit une chaîne de cinq agents. Le détecteur lit le flux des capteurs et repère l'anomalie avant l'arrêt. L'explicateur dit, avec SHAP, quels capteurs ont déclenché l'alerte. Le diagnostic utilise un graphe de propagation et un réseau bayésien pour trouver la cause racine. Le copilote, un LLM avec RAG sur nos manuels, donne la procédure, consignation d'abord, et refuse de répondre sans source. Le planificateur décide qui intervient et envoie l'ordre, avec les mêmes commandes que l'opérateur. L'humain garde la main à chaque étape.")

    # 7 ─ measured results
    sl = new(7, "IA")
    rail(sl, 3, 7, total)
    title(sl, "Mesuré sur des données que les modèles n'avaient jamais vues.")
    tiles = [("97", " %", "des pannes bloquantes signalées avant l'arrêt"), ("29", " min", "d'avance médiane pour planifier l'intervention"),
             ("0,98", "", "fausse alarme par machine et par jour (objectif : 1 au plus)")]
    for k, (n, u, lab) in enumerate(tiles):
        y = 158 + k * 96
        text(sl, 48, y, 280, 62, [[(n, {}), (u, {"size": 30, "color": "muted"})]], size=59, font=HEAD, color="ink", line=0.9)
        text(sl, 48, y + 62, 280, 30, [lab], size=12, line=1.05)
    shp = sl.Shapes.AddChart2(-1, 57, 380, 158, 532, 272)
    shp.Name = "Graphique modèles vs référence"
    shp.AlternativeText = "Barres groupées : cause racine 87 % contre 41,5 % ; vraie panne citée en premier 78 % contre 41 % ; épisodes détectés 97 % contre 82 %"
    ch = shp.Chart
    fill_data(ch, [["", "Notre modèle", "Référence"],
                   ["Cause racine trouvée (graphe / raccourci)", 87, 41.5],
                   ["Vraie panne citée en premier (SHAP / signature)", 78, 41],
                   ["Épisodes détectés (Isolation Forest / z-score)", 97, 82]])
    chart_base(ch)
    ch.HasTitle = TRUE
    ch.ChartTitle.Text = "Nos modèles face à une référence simple (%)"
    ch.ChartTitle.Format.TextFrame2.TextRange.Font.Name = HEAD
    ch.ChartTitle.Format.TextFrame2.TextRange.Font.Size = 15
    ch.ChartTitle.Format.TextFrame2.TextRange.Font.Fill.ForeColor.RGB = rgb("ink")
    ch.ChartTitle.Left = 0
    ch.HasLegend = TRUE
    ch.Legend.Position = -4160
    ch.Legend.Format.TextFrame2.TextRange.Font.Size = 11
    for i, col in ((1, "sa"), (2, "sb")):
        s = ch.SeriesCollection(i)
        s.Format.Fill.ForeColor.RGB = rgb(col)
        s.Format.Line.Visible = FALSE
        s.HasDataLabels = TRUE
        dl = s.DataLabels()
        dl.Position = 2
        dl.NumberFormat = 'General" %"'
        dl.Format.TextFrame2.TextRange.Font.Size = 11
        dl.Format.TextFrame2.TextRange.Font.Bold = TRUE
        dl.Format.TextFrame2.TextRange.Font.Fill.ForeColor.RGB = rgb("ink")
    ch.ChartGroups(1).GapWidth = 70
    ch.ChartGroups(1).Overlap = -6
    va, ca = ch.Axes(2), ch.Axes(1)
    va.MinimumScale, va.MaximumScale, va.MajorUnit = 0, 100, 25
    axis_style(va)
    ca.ReversePlotOrder = TRUE
    ca.Crosses = 2                                # value axis back at the bottom
    axis_style(ca, color="ink", size=11, grid=False, line=True)
    text(sl, 380, 438, 532, 50, [[("Aussi validé sur données publiques réelles : ", {}), ("roulements CWRU", {"color": "ink", "font": HEAD}), (", ROC-AUC 1,00 ; ", {}),
                                  ("moteurs NASA C-MAPSS", {"color": "ink", "font": HEAD}), (", durée de vie restante à 13,5 cycles près (40,5 en prédisant la moyenne) ; ", {}),
                                  ("copilote", {"color": "ink", "font": HEAD}), (", bon manuel 11 fois sur 11.", {})]], size=10.5, line=1.1)
    notes(sl, "Les résultats, mesurés sur des jeux de test jamais vus. 97 % des pannes bloquantes sont signalées avant l'arrêt, avec 29 minutes d'avance médiane, et moins d'une fausse alarme par machine et par jour. Le graphe de propagation trouve la bonne cause racine 87 fois sur 100, contre 41 avec un raccourci simple. Et nous avons validé sur des données publiques réelles : roulements CWRU et moteurs d'avion NASA.")

    # 8 ─ honest benchmark
    sl = new(8, "IA")
    rail(sl, 3, 8, total)
    title(sl, "Nous montrons aussi ce que l'IA ne gagne pas encore.")
    shp = sl.Shapes.AddChart2(-1, 51, 40, 160, 520, 320)
    shp.Name = "Graphique arrêt par stratégie"
    shp.AlternativeText = "Colonnes : arrêt moyen par poste en minutes. Corrective 159,6 ; préventive 158,5 ; conditionnelle 157,0 ; planning OR-Tools 181,9 ; agent PPO 181,7"
    ch = shp.Chart
    fill_data(ch, [["", "Minutes d'arrêt"], ["Corrective", 159.6], ["Préventive", 158.5], ["Conditionnelle", 157.0],
                   ["Planning OR-Tools", 181.9], ["Agent PPO", 181.7]])
    chart_base(ch)
    ch.HasTitle = TRUE
    ch.ChartTitle.Text = "Arrêt moyen de la ligne par poste de 8 h (minutes)"
    ch.ChartTitle.Format.TextFrame2.TextRange.Font.Name = HEAD
    ch.ChartTitle.Format.TextFrame2.TextRange.Font.Size = 15
    ch.ChartTitle.Format.TextFrame2.TextRange.Font.Fill.ForeColor.RGB = rgb("ink")
    ch.HasLegend = FALSE
    s = ch.SeriesCollection(1)
    s.Format.Fill.ForeColor.RGB = rgb("sa")
    s.Format.Line.Visible = FALSE
    s.HasDataLabels = TRUE
    dl = s.DataLabels()
    dl.Position = 2
    dl.NumberFormatLinked = TRUE
    dl.Format.TextFrame2.TextRange.Font.Size = 12
    dl.Format.TextFrame2.TextRange.Font.Bold = TRUE
    dl.Format.TextFrame2.TextRange.Font.Fill.ForeColor.RGB = rgb("ink")
    ch.ChartGroups(1).GapWidth = 80
    va, ca = ch.Axes(2), ch.Axes(1)
    va.MinimumScale, va.MaximumScale, va.MajorUnit = 0, 200, 50
    axis_style(va)
    axis_style(ca, color="ink", size=11, grid=False, line=True)
    text(sl, 48, 486, 520, 14, ["100 postes identiques pour chaque stratégie, jamais vus à l'entraînement ; plus bas = mieux"], size=10, color="dim")
    text(sl, 590, 168, 322, 290, [[("La maintenance conditionnelle gagne. ", {"color": "ink", "font": HEAD}), ("Déclenchée par les capteurs, elle arrête le moins la ligne : 157 min par poste.", {})],
                                  [("L'agent PPO ne bat pas encore les règles : ", {"color": "ink", "font": HEAD}), ("+14 % d'arrêt. Le planning OR-Tools prévoit trop d'arrêts préventifs pour une ligne en série.", {})],
                                  [("Suite : ", {"color": "ink", "font": HEAD}), ("masquage des actions impossibles, plus d'entraînement, et des observations issues du détecteur.", {})]],
         size=12.5, after=14, line=1.1)
    notes(sl, "Nous voulons être honnêtes : sur 100 postes de 8 heures, la règle simple conditionnelle reste la meilleure. Notre agent d'apprentissage par renforcement ne la bat pas encore : 14 % d'arrêt en plus. Nous savons pourquoi et ce qu'il faut faire : masquer les actions impossibles, entraîner plus longtemps, et lui donner les sorties du détecteur.")

    # 9 ─ technical approach
    sl = new(9, "Technique")
    rail(sl, 4, 9, total)
    title(sl, "Une architecture industrielle standard, lancée en une commande.")
    ox, oy = 48, 159
    for k, lab in enumerate(["Terrain", "Données", "Intelligence", "Interfaces"]):
        text(sl, ox + k * 224, oy, 200, 16, [lab], size=13, font=HEAD, color="muted")

    def node(x, y, w, h, head, sub, dashed=False):
        box(sl, ox + x, oy + y, w, h, fill=None if dashed else "panel", line="dim" if dashed else "hair", kind=5, radius=3, dash=dashed)
        text(sl, ox + x + 12, oy + y + 10, w - 24, h - 14, [[(head, {"font": HEAD, "size": 13.5, "color": "ink"})]] + [[(s_, {})] for s_ in sub], size=10, line=1.05, after=1)
    node(0, 25, 192, 75, "Simulateur de ligne", ["6 machines, stocks, opérateurs", "11 pannes calibrées (NASA, CWRU)"])
    node(0, 115, 192, 55, "Machines réelles", ["Demain : OPC UA, MQTT, CSV"], dashed=True)
    node(224, 25, 192, 48, "Broker MQTT", ["Mosquitto"])
    node(224, 85, 192, 48, "Ingestor", ["relance les écritures échouées"])
    node(224, 145, 192, 48, "TimescaleDB", ["séries temporelles, vues KPI"])
    box(sl, ox + 448, oy + 25, 192, 168, fill="panel", line="hair", kind=5, radius=3)
    text(sl, ox + 460, oy + 35, 170, 150, [[("Détecteur temps réel", {"font": HEAD, "size": 13.5, "color": "ink"})], "alarmes expliquées, cause racine",
                                         [("Copilote RAG", {"font": HEAD, "size": 13.5, "color": "ink"})], "manuels, citations obligatoires",
                                         [("Agent de décision", {"font": HEAD, "size": 13.5, "color": "ink"})], "Gymnasium, PPO, OR-Tools, MLflow"],
         size=10, line=1.05, after=3)
    node(672, 25, 192, 48, "API FastAPI", ["REST, WebSocket, historique"])
    node(672, 85, 192, 48, "Jumeau 3D", ["React, Three.js, multijoueur"])
    node(672, 145, 192, 48, "Mode Play", ["score face aux stratégies d'IA"])
    arrow(sl, ox + 194, oy + 49, ox + 221, oy + 49)
    arrow(sl, ox + 418, oy + 49, ox + 445, oy + 49)
    arrow(sl, ox + 642, oy + 49, ox + 669, oy + 49)
    arrow(sl, ox + 320, oy + 74, ox + 320, oy + 83)
    arrow(sl, ox + 320, oy + 134, ox + 320, oy + 143)
    ff = sl.Shapes.BuildFreeform(0, ox + 768, oy + 196)
    for px_, py_ in ((ox + 768, oy + 217), (ox + 96, oy + 217), (ox + 96, oy + 173)):
        ff.AddNodes(0, 0, px_, py_)
    ret = ff.ConvertToShape()
    ret.Fill.Visible = FALSE
    ret.Line.ForeColor.RGB = rgb("brand")
    ret.Line.Weight = 1.5
    ret.Line.EndArrowheadStyle = 2
    text(sl, ox + 210, oy + 221, 600, 14, ["Commandes vers la ligne : 14 commandes typées, les mêmes en simulation et sur machines réelles"], size=10.5, color="ink")
    chips = [("Python", "FastAPI, PyTorch, scikit-learn, SHAP, networkx"), ("Décision", "Stable-Baselines3, OR-Tools"),
             ("Données", "Mosquitto, TimescaleDB, MLflow"), ("Front", "React, TypeScript, Three.js"),
             ("Jeux de données", "AI4I 2020, NASA C-MAPSS, CWRU : 523 000 mesures")]
    x, y = 48, 412
    for b_, rest in chips:
        tb = text(sl, x, y, 400, 16, [[(b_ + " ", {"color": "ink", "font": HEAD}), (rest, {})]], size=10, autosize=True, wrap=False)
        tb.TextFrame2.MarginLeft = tb.TextFrame2.MarginRight = 7
        tb.TextFrame2.MarginTop = tb.TextFrame2.MarginBottom = 3.5
        tb.Fill.Visible = TRUE
        tb.Fill.ForeColor.RGB = rgb("panel")
        tb.Line.Visible = TRUE
        tb.Line.ForeColor.RGB = rgb("hair")
        tb.Line.Weight = 0.75
        if x + tb.Width > 912:
            x, y = 48, y + tb.Height + 6
            tb.Left, tb.Top = x, y
        x += tb.Width + 6
    code = text(sl, 48, 474, 300, 16, ["docker compose up -d --build"], size=11, font="Consolas", color="ink", autosize=True, wrap=False)
    code.TextFrame2.MarginLeft = code.TextFrame2.MarginRight = 5
    code.TextFrame2.MarginTop = code.TextFrame2.MarginBottom = 2
    code.Fill.Visible = TRUE
    code.Fill.ForeColor.RGB = rgb("raised")
    text(sl, 48 + code.Width + 22, 476, 400, 16, ["65 tests back-end et 30 tests front-end automatisés"], size=11)
    notes(sl, "L'approche technique. Une architecture standard de l'industrie : la ligne publie ses capteurs en MQTT, un ingestor les écrit dans TimescaleDB, un détecteur temps réel publie des alarmes expliquées, une API FastAPI les relaie en WebSocket vers le jumeau 3D. Les commandes repartent vers la ligne par le même contrat MQTT : demain, on remplace le simulateur par de vraies machines en OPC UA sans toucher à l'IA. Tout se lance avec une seule commande Docker, et c'est couvert par des tests automatisés.")

    # 10 ─ impact
    sl = new(10, "Impact")
    rail(sl, 5, 10, total)
    title(sl, "Un même produit, trois usages.")
    offers = [("Formation", "Observer et Play", "écoles, centres de formation, nouveaux techniciens", "S'entraîner aux pannes et à la consignation sans risque, avec un score comparé à l'IA."),
              ("Pro", "Avant d'investir", "usines qui préparent un projet de maintenance prédictive", "Leur ligne modélisée, leurs scénarios rejoués, les stratégies comparées avant d'acheter."),
              ("Entreprise", "Après le hackathon", "sites industriels", "Machines réelles connectées, alertes expliquées, cause racine et consignes de réparation ; données gardées sur site.")]
    for k, (h, sm, who, gain) in enumerate(offers):
        x = 48 + k * 288 + (22 if k else 0)
        if k:
            box(sl, 48 + k * 288, 160, 0.75, 180, fill="hair")
        text(sl, x, 160, 258, 180, [[(h, {"font": HEAD, "size": 27, "color": "ink"})], [(sm, {"size": 11.5, "color": "dim"})],
                                   [("Pour ", {"color": "muted"}), (who, {"color": "dim"})], [(gain, {"size": 14.5, "color": "ink"})]],
             size=12, after=7, line=1.05)
    box(sl, 48, 378, 864, 0.75, fill="hair")
    vals = [("29 min", "pour planifier l'intervention au lieu de la subir"), ("Diagnostic court", "la cause racine et la pièce sont montrées, pas seulement l'alerte"),
            ("Sécurité", "la consignation est imposée avant toute intervention"), ("Ouvert", "contrat MQTT standard, pas de dépendance à un fournisseur")]
    for k, (b_, s_) in enumerate(vals):
        text(sl, 48 + k * 221, 395, 200, 90, [[(b_, {"font": HEAD, "size": 23, "color": "ink"})], s_], size=12, after=3, line=1.05)
    text(sl, 48, 500, 600, 14, ["Tarifs : pilote sur demande ; prix fixés après une étude de marché."], size=9.5, color="dim")
    notes(sl, "L'impact. Le même produit sert trois publics : la formation, sans risque ; les usines qui veulent chiffrer un projet de maintenance prédictive avant d'investir ; et à terme les sites industriels, avec de vraies machines connectées. La valeur : 29 minutes d'avance pour planifier au lieu de subir, un diagnostic plus court parce que la cause et la pièce sont montrées, la sécurité imposée, et un contrat ouvert sans dépendance à un fournisseur.")

    # 11 ─ close
    sl = new(11, "Conclusion")
    bleed(sl, "shade_bottom.png")
    bleed(sl, "hero2_169.jpg", "")
    rail(sl, 6, 11, total)
    title(sl, "RootTwin voit la panne venir, montre d'où elle vient et guide la réparation. Et on peut s'y entraîner avant qu'elle n'arrive.",
          y=100, w=760, h=120, size=33)
    text(sl, 48, 280, 650, 110, [[("Prochaines étapes", {"font": HEAD, "size": 15, "color": "muted"})]], size=15)
    text(sl, 48, 304, 650, 110, ["Connecter de vraies machines (OPC UA, MQTT) sur un site pilote", "Lancer un pilote avec un centre de formation",
                                 "Améliorer l'agent de décision et ajouter un modèle supervisé sur AI4I"],
         size=14.5, color="ink", after=6, numbered=True, indent=26)
    text(sl, 48, 452, 500, 40, [[("Merci. ", {}), ("Vos questions ?", {"color": "muted"})]], size=28, font=HEAD, color="ink")
    notes(sl, "Pour conclure : RootTwin voit la panne venir, montre d'où elle vient, guide la réparation, et permet de s'y entraîner. Nos prochaines étapes : connecter de vraies machines sur un site pilote, lancer un pilote avec un centre de formation, et améliorer l'agent de décision. Merci, nous attendons vos questions.")

    for name_, idx in sorted(secs.items(), key=lambda kv: kv[1]):
        pres.SectionProperties.AddBeforeSlide(idx, name_)

    if os.path.exists(OUT):
        os.remove(OUT)
    pres.SaveAs(OUT, 24)
    os.makedirs(RENDER, exist_ok=True)
    for i in range(1, pres.Slides.Count + 1):
        pres.Slides(i).Export(os.path.join(RENDER, f"slide{i:02d}.png"), "PNG", 1920, 1080)
    print("saved", OUT)


if __name__ == "__main__":
    sys.exit(build())
