"""Generates the demo learning materials used by AI Virtual Teacher.

Both files are ORIGINAL sample content written for this demo. They are not
excerpts from any published textbook or course. The app parses these files with
the same pipeline it uses for uploaded files, so every citation it shows points
to a page or slide that really exists in these documents.

Run:  python3 scripts/generate_samples.py
"""
from pathlib import Path

from reportlab.lib.colors import HexColor
from reportlab.lib.enums import TA_CENTER
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import cm
from reportlab.platypus import PageBreak, Paragraph, SimpleDocTemplate, Spacer

from pptx import Presentation
from pptx.dml.color import RGBColor
from pptx.util import Emu, Pt

OUT = Path(__file__).resolve().parent.parent / "public" / "samples"
OUT.mkdir(parents=True, exist_ok=True)

DISCLAIMER = (
    "Demo edition. Sample material written for the AI Virtual Teacher demo. "
    "This is not a published textbook and is not quoted from one."
)

# ---------------------------------------------------------------------------
# Textbook (PDF)
# ---------------------------------------------------------------------------
TEXTBOOK = [
    (
        "4.1 Introduction to Photosynthesis",
        [
            "Photosynthesis is the process by which plants, algae and some bacteria convert light energy into chemical energy stored in sugar. Organisms that make their own food in this way are called autotrophs, or producers. Animals, fungi and most bacteria cannot do this. They are heterotrophs, or consumers, and must obtain energy by eating other organisms.",
            "The overall process can be summarised by a single balanced equation: six molecules of carbon dioxide and six molecules of water, using light energy, produce one molecule of glucose and six molecules of oxygen. Written with formulas: 6CO2 + 6H2O + light energy &rarr; C6H12O6 + 6O2.",
            "The equation hides a great deal of detail. Photosynthesis is not one reaction but two linked stages. The light-dependent reactions capture light energy and store it temporarily in the carrier molecules ATP and NADPH. The Calvin cycle then uses that stored energy to build sugar from carbon dioxide.",
            "A useful way to picture photosynthesis is as a solar-powered factory. Sunlight is the power supply, water and carbon dioxide are the raw materials, glucose is the product, and oxygen is released as a by-product. Like any factory, it can only work as fast as its scarcest input allows.",
            "Key idea: photosynthesis is an energy conversion process. Light energy becomes chemical energy held in the bonds of glucose, which the plant and the organisms that eat it can later release.",
        ],
    ),
    (
        "4.2 Pigments and Light",
        [
            "Light travels as packets of energy called photons. Visible light contains a range of wavelengths that we see as colours, from violet and blue (short wavelengths, higher energy) to red (long wavelengths, lower energy). Plants capture this energy using pigments, molecules that absorb some wavelengths and reflect others.",
            "The main photosynthetic pigment is chlorophyll. Chlorophyll a takes part directly in the light-dependent reactions. Chlorophyll b and the carotenoids are accessory pigments: they absorb additional wavelengths and pass the energy on to chlorophyll a. Carotenoids also protect the chloroplast from damage caused by very bright light.",
            "Chlorophyll absorbs blue and red light most strongly and absorbs very little green light. The green light is reflected or transmitted, which is why most leaves look green to us. In autumn, many trees stop producing chlorophyll, and the yellow and orange carotenoids that were present all along become visible.",
            "A graph showing how strongly a pigment absorbs each wavelength is called an absorption spectrum. A graph showing how quickly photosynthesis happens at each wavelength is called an action spectrum. The two graphs have similar shapes, which is strong evidence that these pigments drive photosynthesis.",
            "Example: a plant grown under pure green light grows poorly compared with one grown under red and blue light of the same brightness, because its pigments absorb so little of the green light.",
        ],
    ),
    (
        "4.3 The Chloroplast",
        [
            "In plants, photosynthesis takes place inside organelles called chloroplasts. They are most numerous in the mesophyll cells in the middle layer of the leaf. A single mesophyll cell can contain dozens of chloroplasts.",
            "Each chloroplast is surrounded by a double membrane, an outer and an inner envelope. Inside is a third membrane system made of flattened sacs called thylakoids. Thylakoids are arranged in stacks called grana (singular: granum). Chlorophyll and the other pigments are embedded in the thylakoid membranes, which is where the light-dependent reactions occur.",
            "The fluid that surrounds the thylakoids is called the stroma. The stroma contains the enzymes of the Calvin cycle, including RuBisCO, so the second stage of photosynthesis happens here. This division of labour between the thylakoid membranes and the stroma mirrors the two stages of photosynthesis.",
            "Raw materials must reach the chloroplasts. Carbon dioxide enters the leaf through small pores called stomata, usually found on the underside of the leaf, and diffuses to the mesophyll cells. Water is absorbed by the roots and carried up to the leaves through xylem vessels.",
            "Analogy: if the chloroplast is a factory, the thylakoid membranes are the power station that converts sunlight into usable energy, and the stroma is the assembly floor where that energy is used to build sugar.",
        ],
    ),
    (
        "4.4 The Light-Dependent Reactions",
        [
            "The light-dependent reactions take place in the thylakoid membranes and require light. Their job is to convert light energy into chemical energy in the form of ATP and NADPH, which are then used in the stroma.",
            "The process begins when pigments in photosystem II absorb light. The energy excites electrons in chlorophyll a, which are passed to an electron transport chain. To replace these electrons, photosystem II splits water molecules. This splitting of water by light is called photolysis. It releases hydrogen ions (protons) and oxygen gas. All of the oxygen produced by photosynthesis comes from water, not from carbon dioxide.",
            "As electrons move along the electron transport chain, their energy is used to pump hydrogen ions into the thylakoid space. The ions then flow back out through an enzyme called ATP synthase, which uses this flow to make ATP. Producing ATP in this way is called photophosphorylation.",
            "The electrons then reach photosystem I, where they are energised again by light. Finally, they are used to reduce the carrier NADP+ to NADPH.",
            "Summary of inputs and outputs: the light-dependent reactions use light, water, ADP and NADP+. They produce oxygen, which leaves the leaf, and ATP and NADPH, which move to the stroma to power the Calvin cycle.",
            "Analogy: the light-dependent reactions are like charging batteries. Light charges ATP and NADPH, and the charged batteries are carried to the Calvin cycle, where they are used up and returned for recharging.",
        ],
    ),
    (
        "4.5 The Calvin Cycle",
        [
            "The Calvin cycle takes place in the stroma. It does not use light directly, which is why it is sometimes called the light-independent stage. It still depends on the ATP and NADPH made by the light-dependent reactions, so in practice it stops soon after the light is switched off.",
            "The cycle has three phases. In carbon fixation, the enzyme RuBisCO attaches a molecule of carbon dioxide to a five-carbon sugar called RuBP. The resulting six-carbon compound is unstable and immediately splits into two three-carbon molecules.",
            "In the reduction phase, ATP and NADPH are used to convert these three-carbon molecules into a three-carbon sugar called G3P (glyceraldehyde-3-phosphate). In the regeneration phase, most of the G3P is rearranged, using more ATP, to rebuild RuBP so that the cycle can continue.",
            "For every three molecules of carbon dioxide that enter the cycle, one molecule of G3P leaves it as a net product. Two G3P molecules can be combined to make one glucose molecule. Plants also use G3P to make sucrose for transport, starch for storage and cellulose for cell walls.",
            "RuBisCO works quite slowly, so plants make large amounts of it. It is often described as the most abundant protein on Earth.",
            "Example: a carbon atom in the carbon dioxide you breathe out could be fixed by RuBisCO in a leaf, become part of a starch molecule in a potato, and later be eaten and returned to the air through respiration.",
        ],
    ),
    (
        "4.6 Factors Affecting the Rate of Photosynthesis",
        [
            "The rate of photosynthesis can be measured by how quickly a plant produces oxygen or takes up carbon dioxide. Three main external factors affect this rate: light intensity, carbon dioxide concentration and temperature.",
            "Light intensity: as light intensity increases, the rate of photosynthesis increases, because more energy is available for the light-dependent reactions. Eventually the rate levels off. At that point increasing the light further has no effect, because another factor is now in short supply.",
            "Carbon dioxide concentration: carbon dioxide is the raw material of the Calvin cycle. Increasing its concentration increases the rate until, again, some other factor limits the process.",
            "Temperature: the Calvin cycle depends on enzymes, so temperature affects the rate. Warming increases the rate up to an optimum, often around 25 to 35 degrees Celsius for many plants. Above the optimum, the rate falls quickly as enzymes begin to denature and stomata close to reduce water loss.",
            "The principle of limiting factors states that when a process depends on several factors, its rate is limited by the factor that is in shortest supply. Improving any other factor will not increase the rate.",
            "Example: commercial greenhouse growers use this principle. They may add artificial lighting, raise carbon dioxide levels with burners and control heating so that no single factor limits growth, which increases crop yields. Adding extra light is wasted money if carbon dioxide is the limiting factor.",
        ],
    ),
    (
        "4.7 Photosynthesis and the Biosphere",
        [
            "Photosynthesis supports almost all life on Earth. The glucose made by producers is the source of energy and carbon for food chains. When a herbivore eats a plant, and a carnivore eats the herbivore, energy that was first captured by photosynthesis is passed along the chain.",
            "Photosynthesis is also the source of the oxygen in the atmosphere. Most organisms use this oxygen in aerobic respiration, the process that releases energy from glucose. Respiration is in many ways the reverse of photosynthesis: it uses glucose and oxygen and produces carbon dioxide and water.",
            "Plants carry out both processes. During the day photosynthesis usually happens faster than respiration, so a leaf takes in carbon dioxide and releases oxygen overall. At night, without light, only respiration occurs.",
            "Photosynthesis plays a central role in the carbon cycle. It removes carbon dioxide from the atmosphere and locks the carbon into organic molecules. Forests and ocean algae store large amounts of carbon in this way, so changes in plant cover affect the amount of carbon dioxide in the atmosphere.",
            "Comparison: photosynthesis stores energy and occurs only in cells with chloroplasts. Respiration releases energy and occurs in the mitochondria of almost all living cells, including plant cells.",
        ],
    ),
    (
        "Review Questions and Glossary",
        [
            "<b>Review questions.</b> (1) Write the balanced equation for photosynthesis. (2) Why do most leaves appear green? (3) Name the two main regions of the chloroplast and state which stage of photosynthesis happens in each. (4) Where does the oxygen released during photosynthesis come from? (5) What are the three phases of the Calvin cycle? (6) Explain why adding more light does not always increase the rate of photosynthesis.",
            "<b>ATP</b>: an energy-carrying molecule produced in the light-dependent reactions and used in the Calvin cycle.",
            "<b>Autotroph</b>: an organism that makes its own food from inorganic substances, for example by photosynthesis.",
            "<b>Calvin cycle</b>: the series of enzyme-controlled reactions in the stroma that builds sugar from carbon dioxide.",
            "<b>Chlorophyll</b>: the green pigment that absorbs light energy for photosynthesis.",
            "<b>Limiting factor</b>: the factor in shortest supply, which restricts the rate of a process.",
            "<b>NADPH</b>: an electron carrier produced in the light-dependent reactions and used to reduce carbon compounds in the Calvin cycle.",
            "<b>Photolysis</b>: the splitting of water molecules using light energy, which releases oxygen.",
            "<b>RuBisCO</b>: the enzyme that fixes carbon dioxide by attaching it to RuBP.",
            "<b>Stomata</b>: pores in the leaf surface through which gases are exchanged.",
            "<b>Thylakoid</b>: a flattened membrane sac in the chloroplast where the light-dependent reactions take place.",
        ],
    ),
]


def build_pdf(path: Path) -> None:
    styles = getSampleStyleSheet()
    body = ParagraphStyle("body", parent=styles["BodyText"], fontName="Times-Roman", fontSize=11.5, leading=16.5, spaceAfter=9)
    h1 = ParagraphStyle("h1", parent=styles["Heading1"], fontName="Helvetica-Bold", fontSize=19, textColor=HexColor("#1f3a5f"), spaceAfter=14)
    cover_title = ParagraphStyle("ct", parent=h1, fontSize=30, leading=36, alignment=TA_CENTER)
    cover_sub = ParagraphStyle("cs", parent=body, fontName="Helvetica", fontSize=14, alignment=TA_CENTER, textColor=HexColor("#444444"))
    note = ParagraphStyle("note", parent=body, fontName="Helvetica-Oblique", fontSize=10, alignment=TA_CENTER, textColor=HexColor("#8a3b12"))

    def footer(canvas, doc):
        canvas.saveState()
        canvas.setFont("Helvetica", 8.5)
        canvas.setFillColor(HexColor("#777777"))
        canvas.drawString(2 * cm, 1.2 * cm, "Foundations of Plant Biology (Demo Edition) - Chapter 4")
        canvas.drawRightString(A4[0] - 2 * cm, 1.2 * cm, f"Page {doc.page}")
        canvas.restoreState()

    story = [
        Spacer(1, 6 * cm),
        Paragraph("Foundations of Plant Biology", cover_title),
        Spacer(1, 0.6 * cm),
        Paragraph("Chapter 4: Photosynthesis", cover_sub),
        Spacer(1, 4 * cm),
        Paragraph(DISCLAIMER, note),
        PageBreak(),
    ]
    for i, (heading, paras) in enumerate(TEXTBOOK):
        story.append(Paragraph(heading, h1))
        story.extend(Paragraph(p, body) for p in paras)
        if i < len(TEXTBOOK) - 1:
            story.append(PageBreak())

    doc = SimpleDocTemplate(str(path), pagesize=A4, leftMargin=2.3 * cm, rightMargin=2.3 * cm, topMargin=2.2 * cm, bottomMargin=2.2 * cm,
                            title="Foundations of Plant Biology - Chapter 4 (Demo Edition)", author="AI Virtual Teacher demo")
    doc.build(story, onFirstPage=footer, onLaterPages=footer)


# ---------------------------------------------------------------------------
# Presentation (PPTX)
# ---------------------------------------------------------------------------
SLIDES = [
    ("Photosynthesis", ["How plants capture light energy", "Biology - Unit 4 - Lesson 1"],
     "Welcome the class and introduce the topic. Explain that today's lesson follows Chapter 4 of the course textbook."),
    ("What Is Photosynthesis?", ["Plants convert light energy into chemical energy", "Autotrophs make their own food", "6CO2 + 6H2O + light -> C6H12O6 + 6O2", "Two linked stages: light-dependent reactions and the Calvin cycle"],
     "Emphasise that photosynthesis is an energy conversion. Check that students can identify the reactants and products in the equation."),
    ("Inside the Chloroplast", ["Chloroplasts are found mainly in mesophyll cells", "Thylakoids are stacked into grana", "Stroma is the fluid surrounding the thylakoids", "Chlorophyll absorbs red and blue light, reflects green"],
     "Link structure to function: the thylakoid membranes host the light-dependent reactions and the stroma hosts the Calvin cycle."),
    ("Light-Dependent Reactions", ["Take place in the thylakoid membranes", "Water is split (photolysis) and oxygen is released", "Electron transport chain drives ATP synthase", "Products: ATP and NADPH"],
     "Common misconception: students often think the oxygen comes from carbon dioxide. Make clear it comes from water."),
    ("The Calvin Cycle", ["Takes place in the stroma", "Carbon fixation by the enzyme RuBisCO", "ATP and NADPH reduce carbon compounds to G3P", "RuBP is regenerated so the cycle continues"],
     "Stress that the Calvin cycle depends on the products of the light-dependent reactions, even though it does not use light directly."),
    ("Factors Affecting the Rate", ["Light intensity", "Carbon dioxide concentration", "Temperature", "The limiting factor sets the overall rate"],
     "Use the greenhouse example to show how limiting factors are used in practice."),
    ("Why Photosynthesis Matters", ["Provides energy for almost all food chains", "Produces the oxygen in our atmosphere", "Removes carbon dioxide in the carbon cycle"],
     "Connect photosynthesis to respiration and the carbon cycle."),
    ("Lesson Summary", ["Light energy is converted into chemical energy", "Stage 1: light-dependent reactions (thylakoids)", "Stage 2: Calvin cycle (stroma)", "Rate is controlled by limiting factors"],
     "Close with a quick review question and point students to the review questions at the end of the chapter."),
]


def build_pptx(path: Path) -> None:
    prs = Presentation()
    prs.slide_width, prs.slide_height = Emu(12192000), Emu(6858000)  # 16:9
    for idx, (title, bullets, notes) in enumerate(SLIDES):
        layout = prs.slide_layouts[0] if idx == 0 else prs.slide_layouts[1]
        slide = prs.slides.add_slide(layout)
        slide.shapes.title.text = title
        body = slide.placeholders[1].text_frame
        body.text = bullets[0]
        for b in bullets[1:]:
            body.add_paragraph().text = b
        for p in body.paragraphs:
            for r in p.runs:
                r.font.size = Pt(24 if idx else 22)
                r.font.color.rgb = RGBColor(0x33, 0x33, 0x33)
        slide.notes_slide.notes_text_frame.text = notes
    prs.core_properties.title = "Photosynthesis - Lesson 1 (Demo deck)"
    prs.core_properties.comments = DISCLAIMER
    prs.save(str(path))


if __name__ == "__main__":
    build_pdf(OUT / "photosynthesis-textbook-demo.pdf")
    build_pptx(OUT / "photosynthesis-lesson-demo.pptx")
    print("Wrote samples to", OUT)
