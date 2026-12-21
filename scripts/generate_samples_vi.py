"""Generates the Vietnamese demo learning materials used by AI Virtual Teacher.

Both files are ORIGINAL sample content written for this demo (a Vietnamese edition of the
English sample in generate_samples.py). They are not excerpts from any published textbook.

Run:  python3 scripts/generate_samples_vi.py
"""
from pathlib import Path

from reportlab.lib.colors import HexColor
from reportlab.lib.enums import TA_CENTER
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import cm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import PageBreak, Paragraph, SimpleDocTemplate, Spacer

from pptx import Presentation
from pptx.dml.color import RGBColor
from pptx.util import Emu, Pt

OUT = Path(__file__).resolve().parent.parent / "public" / "samples"
OUT.mkdir(parents=True, exist_ok=True)

FONT_DIR = Path("/usr/share/fonts/truetype/dejavu")
pdfmetrics.registerFont(TTFont("DejaVuSerif", str(FONT_DIR / "DejaVuSerif.ttf")))
pdfmetrics.registerFont(TTFont("DejaVuSans", str(FONT_DIR / "DejaVuSans.ttf")))
pdfmetrics.registerFont(TTFont("DejaVuSans-Bold", str(FONT_DIR / "DejaVuSans-Bold.ttf")))

DISCLAIMER = (
    "Bản demo. Tài liệu mẫu viết riêng cho bản demo AI Virtual Teacher. "
    "Đây không phải sách giáo khoa đã xuất bản và không trích từ sách nào."
)

TEXTBOOK = [
    (
        "4.1 Giới thiệu về quang hợp",
        [
            "Quang hợp là quá trình thực vật, tảo và một số vi khuẩn chuyển hoá năng lượng ánh sáng thành năng lượng hoá học tích luỹ trong đường. Những sinh vật tự tạo ra chất hữu cơ theo cách này được gọi là sinh vật tự dưỡng, hay sinh vật sản xuất. Động vật, nấm và phần lớn vi khuẩn không làm được điều đó. Chúng là sinh vật dị dưỡng, hay sinh vật tiêu thụ, và phải lấy năng lượng bằng cách ăn các sinh vật khác.",
            "Toàn bộ quá trình có thể tóm tắt bằng một phương trình: sáu phân tử carbon dioxide và sáu phân tử nước, nhờ năng lượng ánh sáng, tạo ra một phân tử glucose và sáu phân tử oxygen. Viết bằng công thức: 6CO2 + 6H2O + năng lượng ánh sáng &rarr; C6H12O6 + 6O2.",
            "Phương trình này che giấu rất nhiều chi tiết. Quang hợp không phải là một phản ứng mà gồm hai pha liên kết với nhau. Pha sáng thu nhận năng lượng ánh sáng và tạm thời tích luỹ nó trong các phân tử mang năng lượng ATP và NADPH. Sau đó chu trình Calvin dùng năng lượng đó để tổng hợp đường từ carbon dioxide.",
            "Có thể hình dung quang hợp như một nhà máy chạy bằng năng lượng mặt trời. Ánh sáng là nguồn điện, nước và carbon dioxide là nguyên liệu, glucose là sản phẩm, còn oxygen được thải ra như một sản phẩm phụ. Giống như mọi nhà máy, nó chỉ chạy nhanh được đến mức mà nguyên liệu khan hiếm nhất cho phép.",
            "Ý chính: quang hợp là một quá trình chuyển hoá năng lượng. Năng lượng ánh sáng trở thành năng lượng hoá học nằm trong các liên kết của glucose, mà cây và các sinh vật ăn cây có thể giải phóng ra sau này.",
        ],
    ),
    (
        "4.2 Sắc tố và ánh sáng",
        [
            "Ánh sáng truyền đi dưới dạng các gói năng lượng gọi là photon. Ánh sáng nhìn thấy gồm nhiều bước sóng mà ta thấy là các màu, từ tím và lam (bước sóng ngắn, năng lượng cao) đến đỏ (bước sóng dài, năng lượng thấp). Thực vật thu nhận năng lượng này bằng các sắc tố, là những phân tử hấp thụ một số bước sóng và phản xạ các bước sóng khác.",
            "Sắc tố quang hợp chính là diệp lục. Diệp lục a trực tiếp tham gia vào pha sáng. Diệp lục b và carotenoid là các sắc tố phụ: chúng hấp thụ thêm các bước sóng khác và truyền năng lượng cho diệp lục a. Carotenoid còn bảo vệ lục lạp khỏi bị tổn thương khi ánh sáng quá mạnh.",
            "Diệp lục hấp thụ mạnh nhất ánh sáng xanh lam và ánh sáng đỏ, và hấp thụ rất ít ánh sáng xanh lục. Ánh sáng xanh lục bị phản xạ hoặc truyền qua, vì vậy phần lớn lá cây có màu xanh lục. Vào mùa thu, nhiều cây ngừng tổng hợp diệp lục, và các carotenoid màu vàng, cam vốn có sẵn trong lá trở nên dễ thấy.",
            "Đồ thị biểu diễn mức độ hấp thụ của một sắc tố ở từng bước sóng gọi là phổ hấp thụ. Đồ thị biểu diễn tốc độ quang hợp ở từng bước sóng gọi là phổ tác dụng. Hai đồ thị có hình dạng giống nhau, đây là bằng chứng mạnh cho thấy chính các sắc tố này điều khiển quang hợp.",
            "Ví dụ: một cây trồng dưới ánh sáng xanh lục thuần phát triển kém hơn so với cây trồng dưới ánh sáng đỏ và xanh lam có cùng độ sáng, vì sắc tố của nó hấp thụ quá ít ánh sáng xanh lục.",
        ],
    ),
    (
        "4.3 Lục lạp",
        [
            "Ở thực vật, quang hợp diễn ra bên trong bào quan gọi là lục lạp. Lục lạp có nhiều nhất trong các tế bào mô giậu và mô xốp ở lớp giữa của lá, gọi chung là thịt lá. Một tế bào thịt lá có thể chứa hàng chục lục lạp.",
            "Mỗi lục lạp được bao bọc bởi một lớp màng kép gồm màng ngoài và màng trong. Bên trong là hệ thống màng thứ ba gồm các túi dẹt gọi là thylakoid. Các thylakoid xếp chồng lên nhau thành các hạt grana. Diệp lục và các sắc tố khác nằm trên màng thylakoid, và đây là nơi diễn ra pha sáng.",
            "Phần dịch bao quanh các thylakoid gọi là chất nền (stroma). Chất nền chứa các enzyme của chu trình Calvin, trong đó có RuBisCO, vì vậy pha thứ hai của quang hợp diễn ra ở đây. Sự phân công giữa màng thylakoid và chất nền phản ánh đúng hai pha của quang hợp.",
            "Nguyên liệu phải được đưa đến lục lạp. Carbon dioxide đi vào lá qua các lỗ nhỏ gọi là khí khổng, thường nằm ở mặt dưới của lá, rồi khuếch tán đến các tế bào thịt lá. Nước được rễ hấp thụ và vận chuyển lên lá qua mạch gỗ.",
            "Hình ảnh so sánh: nếu lục lạp là một nhà máy thì màng thylakoid là trạm phát điện biến ánh sáng thành năng lượng sử dụng được, còn chất nền là phân xưởng lắp ráp, nơi năng lượng đó được dùng để tạo ra đường.",
        ],
    ),
    (
        "4.4 Pha sáng",
        [
            "Pha sáng diễn ra trên màng thylakoid và cần có ánh sáng. Nhiệm vụ của pha sáng là chuyển năng lượng ánh sáng thành năng lượng hoá học dưới dạng ATP và NADPH, sau đó được dùng trong chất nền.",
            "Quá trình bắt đầu khi sắc tố ở hệ quang hoá II hấp thụ ánh sáng. Năng lượng này kích thích các electron của diệp lục a, và các electron được chuyển sang chuỗi truyền electron. Để bù lại số electron đã mất, hệ quang hoá II phân li các phân tử nước. Sự phân li nước nhờ ánh sáng gọi là quang phân li nước. Quá trình này giải phóng ion hydrogen (proton) và khí oxygen. Toàn bộ oxygen do quang hợp tạo ra đều có nguồn gốc từ nước, không phải từ carbon dioxide.",
            "Khi các electron di chuyển dọc chuỗi truyền electron, năng lượng của chúng được dùng để bơm ion hydrogen vào xoang thylakoid. Sau đó các ion chảy ngược ra ngoài qua một enzyme gọi là ATP synthase, enzyme này dùng dòng ion đó để tổng hợp ATP. Cách tạo ATP này gọi là quang phosphoryl hoá.",
            "Tiếp theo, các electron đến hệ quang hoá I và lại được ánh sáng cung cấp năng lượng. Cuối cùng, chúng được dùng để khử chất mang NADP+ thành NADPH.",
            "Tóm tắt đầu vào và đầu ra: pha sáng sử dụng ánh sáng, nước, ADP và NADP+. Pha sáng tạo ra oxygen, được thải ra khỏi lá, cùng với ATP và NADPH, được chuyển vào chất nền để cung cấp năng lượng cho chu trình Calvin.",
            "Hình ảnh so sánh: pha sáng giống như việc sạc pin. Ánh sáng sạc đầy ATP và NADPH, rồi những viên pin đã sạc được mang đến chu trình Calvin, ở đó chúng được dùng hết và quay lại để sạc tiếp.",
        ],
    ),
    (
        "4.5 Chu trình Calvin",
        [
            "Chu trình Calvin diễn ra trong chất nền. Chu trình không dùng ánh sáng trực tiếp, vì thế đôi khi được gọi là pha tối. Tuy vậy, nó vẫn phụ thuộc vào ATP và NADPH do pha sáng tạo ra, nên trên thực tế chu trình dừng lại ngay sau khi tắt ánh sáng.",
            "Chu trình gồm ba giai đoạn. Trong giai đoạn cố định carbon, enzyme RuBisCO gắn một phân tử carbon dioxide vào một loại đường năm carbon gọi là RuBP. Hợp chất sáu carbon tạo thành không bền và lập tức tách thành hai phân tử ba carbon.",
            "Trong giai đoạn khử, ATP và NADPH được dùng để biến các phân tử ba carbon này thành một loại đường ba carbon gọi là G3P (glyceraldehyde-3-phosphate). Trong giai đoạn tái sinh, phần lớn G3P được sắp xếp lại, có dùng thêm ATP, để tạo lại RuBP giúp chu trình tiếp tục.",
            "Cứ ba phân tử carbon dioxide đi vào chu trình thì có một phân tử G3P đi ra làm sản phẩm. Hai phân tử G3P có thể kết hợp để tạo một phân tử glucose. Cây còn dùng G3P để tạo sucrose để vận chuyển, tinh bột để dự trữ và cellulose để xây dựng thành tế bào.",
            "RuBisCO hoạt động khá chậm, nên cây tạo ra rất nhiều enzyme này. RuBisCO thường được xem là loại protein có nhiều nhất trên Trái Đất.",
            "Ví dụ: một nguyên tử carbon trong khí carbon dioxide em thở ra có thể được RuBisCO trong lá cây cố định, trở thành một phần của phân tử tinh bột trong củ khoai tây, rồi sau đó được ăn vào và trở lại không khí qua hô hấp.",
        ],
    ),
    (
        "4.6 Các nhân tố ảnh hưởng đến cường độ quang hợp",
        [
            "Cường độ quang hợp có thể đo bằng tốc độ cây thải ra oxygen hoặc hấp thụ carbon dioxide. Có ba nhân tố bên ngoài chính ảnh hưởng đến cường độ này: cường độ ánh sáng, nồng độ carbon dioxide và nhiệt độ.",
            "Cường độ ánh sáng: khi cường độ ánh sáng tăng, cường độ quang hợp tăng vì pha sáng có thêm năng lượng. Đến một lúc, cường độ quang hợp không tăng nữa. Khi đó tăng thêm ánh sáng cũng không có tác dụng, vì một nhân tố khác đang bị thiếu.",
            "Nồng độ carbon dioxide: carbon dioxide là nguyên liệu của chu trình Calvin. Tăng nồng độ carbon dioxide làm tăng cường độ quang hợp cho đến khi một nhân tố khác lại giới hạn quá trình.",
            "Nhiệt độ: chu trình Calvin phụ thuộc vào enzyme, nên nhiệt độ ảnh hưởng đến cường độ quang hợp. Nhiệt độ tăng làm cường độ quang hợp tăng đến một giá trị tối ưu, với nhiều loài cây vào khoảng 25 đến 35 độ C. Trên mức tối ưu, cường độ quang hợp giảm nhanh vì enzyme bắt đầu bị biến tính và khí khổng đóng lại để giảm mất nước.",
            "Nguyên lí nhân tố giới hạn phát biểu rằng khi một quá trình phụ thuộc vào nhiều nhân tố, tốc độ của nó bị giới hạn bởi nhân tố thiếu hụt nhất. Cải thiện bất kì nhân tố nào khác cũng không làm tăng tốc độ.",
            "Ví dụ: người trồng rau trong nhà kính áp dụng nguyên lí này. Họ có thể bổ sung đèn chiếu sáng, tăng nồng độ carbon dioxide và điều chỉnh nhiệt độ để không nhân tố nào giới hạn sự sinh trưởng, nhờ đó tăng năng suất. Bổ sung ánh sáng sẽ lãng phí nếu carbon dioxide đang là nhân tố giới hạn.",
        ],
    ),
    (
        "4.7 Quang hợp và sinh quyển",
        [
            "Quang hợp duy trì gần như toàn bộ sự sống trên Trái Đất. Glucôzơ do sinh vật sản xuất tạo ra là nguồn năng lượng và nguồn carbon cho các chuỗi thức ăn. Khi động vật ăn cỏ ăn cây, rồi động vật ăn thịt ăn động vật ăn cỏ, năng lượng ban đầu được quang hợp thu nhận sẽ được truyền dọc theo chuỗi.",
            "Quang hợp cũng là nguồn tạo ra oxygen trong khí quyển. Phần lớn sinh vật dùng oxygen này trong hô hấp hiếu khí, quá trình giải phóng năng lượng từ glucose. Về nhiều mặt, hô hấp là quá trình ngược lại của quang hợp: nó dùng glucose và oxygen, tạo ra carbon dioxide và nước.",
            "Thực vật thực hiện cả hai quá trình. Ban ngày quang hợp thường diễn ra nhanh hơn hô hấp, nên nhìn chung lá hấp thụ carbon dioxide và thải ra oxygen. Ban đêm, khi không có ánh sáng, chỉ có hô hấp diễn ra.",
            "Quang hợp giữ vai trò trung tâm trong chu trình carbon. Quang hợp lấy carbon dioxide từ khí quyển và giữ carbon lại trong các phân tử hữu cơ. Rừng và tảo biển tích trữ một lượng lớn carbon theo cách này, nên sự thay đổi diện tích thảm thực vật ảnh hưởng đến lượng carbon dioxide trong khí quyển.",
            "So sánh: quang hợp tích luỹ năng lượng và chỉ diễn ra ở tế bào có lục lạp. Hô hấp giải phóng năng lượng và diễn ra trong ti thể của hầu hết các tế bào sống, kể cả tế bào thực vật.",
        ],
    ),
    (
        "Câu hỏi ôn tập và thuật ngữ",
        [
            "<b>Câu hỏi ôn tập.</b> (1) Viết phương trình tổng quát của quang hợp. (2) Vì sao phần lớn lá cây có màu xanh lục? (3) Kể tên hai vùng chính của lục lạp và cho biết pha nào của quang hợp diễn ra ở mỗi vùng. (4) Ôxi giải phóng trong quang hợp có nguồn gốc từ đâu? (5) Chu trình Calvin gồm những giai đoạn nào? (6) Giải thích vì sao tăng ánh sáng không phải lúc nào cũng làm tăng cường độ quang hợp.",
            "<b>ATP</b>: phân tử mang năng lượng được tạo ra trong pha sáng và được dùng trong chu trình Calvin.",
            "<b>Sinh vật tự dưỡng</b>: sinh vật tự tổng hợp chất hữu cơ từ chất vô cơ, ví dụ nhờ quang hợp.",
            "<b>Chu trình Calvin</b>: chuỗi phản ứng do enzyme điều khiển trong chất nền, tổng hợp đường từ carbon dioxide.",
            "<b>Diệp lục</b>: sắc tố màu xanh lục hấp thụ năng lượng ánh sáng cho quang hợp.",
            "<b>Nhân tố giới hạn</b>: nhân tố thiếu hụt nhất, quyết định tốc độ của một quá trình.",
            "<b>NADPH</b>: chất mang electron được tạo ra trong pha sáng và dùng để khử các hợp chất carbon trong chu trình Calvin.",
            "<b>Quang phân li nước</b>: sự phân li phân tử nước nhờ năng lượng ánh sáng, giải phóng oxygen.",
            "<b>RuBisCO</b>: enzyme cố định carbon dioxide bằng cách gắn nó vào RuBP.",
            "<b>Khí khổng</b>: các lỗ nhỏ trên bề mặt lá, nơi trao đổi khí.",
            "<b>Thylakoid</b>: túi màng dẹt trong lục lạp, nơi diễn ra pha sáng.",
        ],
    ),
]


def build_pdf(path: Path) -> None:
    styles = getSampleStyleSheet()
    body = ParagraphStyle("body", parent=styles["BodyText"], fontName="DejaVuSerif", fontSize=11, leading=16.5, spaceAfter=9)
    h1 = ParagraphStyle("h1", parent=styles["Heading1"], fontName="DejaVuSans-Bold", fontSize=18, leading=23, textColor=HexColor("#1f3a5f"), spaceAfter=14)
    cover_title = ParagraphStyle("ct", parent=h1, fontSize=28, leading=36, alignment=TA_CENTER)
    cover_sub = ParagraphStyle("cs", parent=body, fontName="DejaVuSans", fontSize=14, alignment=TA_CENTER, textColor=HexColor("#444444"))
    note = ParagraphStyle("note", parent=body, fontName="DejaVuSans", fontSize=9.5, alignment=TA_CENTER, textColor=HexColor("#8a3b12"))

    def footer(canvas, doc):
        canvas.saveState()
        canvas.setFont("DejaVuSans", 8.5)
        canvas.setFillColor(HexColor("#777777"))
        canvas.drawString(2 * cm, 1.2 * cm, "Cơ sở Sinh học thực vật (Bản demo) - Chương 4")
        canvas.drawRightString(A4[0] - 2 * cm, 1.2 * cm, f"Trang {doc.page}")
        canvas.restoreState()

    story = [
        Spacer(1, 6 * cm),
        Paragraph("Cơ sở Sinh học thực vật", cover_title),
        Spacer(1, 0.6 * cm),
        Paragraph("Chương 4: Quang hợp", cover_sub),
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
                            title="Cơ sở Sinh học thực vật - Chương 4 (Bản demo)", author="AI Virtual Teacher demo")
    doc.build(story, onFirstPage=footer, onLaterPages=footer)


SLIDES = [
    ("Quang hợp", ["Thực vật thu nhận năng lượng ánh sáng như thế nào", "Sinh học 11 - Chương 4 - Bài 1"],
     "Chào cả lớp và giới thiệu chủ đề. Nói rõ bài hôm nay bám theo Chương 4 của sách giáo khoa."),
    ("Quang hợp là gì?", ["Thực vật chuyển năng lượng ánh sáng thành năng lượng hoá học", "Sinh vật tự dưỡng tự tổng hợp chất hữu cơ", "6CO2 + 6H2O + ánh sáng -> C6H12O6 + 6O2", "Hai pha liên kết: pha sáng và chu trình Calvin"],
     "Nhấn mạnh quang hợp là quá trình chuyển hoá năng lượng. Kiểm tra học sinh có xác định được chất tham gia và sản phẩm trong phương trình không."),
    ("Bên trong lục lạp", ["Lục lạp tập trung chủ yếu ở tế bào thịt lá", "Các thylakoid xếp chồng thành grana", "Chất nền là phần dịch bao quanh thylakoid", "Diệp lục hấp thụ ánh sáng đỏ và xanh lam, phản xạ ánh sáng xanh lục"],
     "Liên hệ cấu tạo với chức năng: màng thylakoid là nơi diễn ra pha sáng, chất nền là nơi diễn ra chu trình Calvin."),
    ("Pha sáng", ["Diễn ra trên màng thylakoid", "Nước bị phân li (quang phân li) và giải phóng oxygen", "Chuỗi truyền electron vận hành ATP synthase", "Sản phẩm: ATP và NADPH"],
     "Quan niệm sai thường gặp: học sinh hay nghĩ oxygen đến từ carbon dioxide. Cần nói rõ oxygen đến từ nước."),
    ("Chu trình Calvin", ["Diễn ra trong chất nền", "Cố định carbon nhờ enzyme RuBisCO", "ATP và NADPH khử hợp chất carbon thành G3P", "RuBP được tái sinh để chu trình tiếp tục"],
     "Nhấn mạnh chu trình Calvin phụ thuộc vào sản phẩm của pha sáng, dù không dùng ánh sáng trực tiếp."),
    ("Các nhân tố ảnh hưởng", ["Cường độ ánh sáng", "Nồng độ carbon dioxide", "Nhiệt độ", "Nhân tố giới hạn quyết định tốc độ chung"],
     "Dùng ví dụ nhà kính để cho thấy nhân tố giới hạn được áp dụng trong thực tế."),
    ("Vì sao quang hợp quan trọng", ["Cung cấp năng lượng cho hầu hết các chuỗi thức ăn", "Tạo ra oxygen trong khí quyển", "Lấy carbon dioxide ra khỏi khí quyển trong chu trình carbon"],
     "Liên hệ quang hợp với hô hấp và chu trình carbon."),
    ("Tổng kết bài học", ["Năng lượng ánh sáng được chuyển thành năng lượng hoá học", "Pha 1: pha sáng (thylakoid)", "Pha 2: chu trình Calvin (chất nền)", "Cường độ quang hợp chịu tác động của nhân tố giới hạn"],
     "Kết thúc bằng một câu hỏi ôn nhanh và nhắc học sinh làm câu hỏi ôn tập cuối chương."),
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
    prs.core_properties.title = "Quang hợp - Bài 1 (Slide demo)"
    prs.core_properties.comments = DISCLAIMER
    prs.save(str(path))


if __name__ == "__main__":
    build_pdf(OUT / "quang-hop-sach-demo.pdf")
    build_pptx(OUT / "quang-hop-bai-giang-demo.pptx")
    print("Wrote Vietnamese samples to", OUT)
