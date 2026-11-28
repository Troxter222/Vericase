"""Render shared presentation content to editable PPTX and paginated PDF."""
from io import BytesIO
import json
import os
from pathlib import Path

from PIL import Image, ImageDraw
from pptx import Presentation
from pptx.dml.color import RGBColor
from pptx.enum.shapes import MSO_CONNECTOR, MSO_SHAPE
from pptx.enum.text import MSO_ANCHOR
from pptx.util import Inches, Pt
from reportlab.lib.colors import HexColor
from reportlab.lib.utils import ImageReader
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas

from sentinel.analytical_network import SANN
from sentinel.simulation import compare

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "presentation"
FONT_DIR = Path(os.environ.get("SENTINEL_FONT_DIR", "/usr/share/fonts/noto"))
for alias, font in (("Sans", "NotoSans-Regular"), ("Bold", "NotoSans-Bold"), ("Serif", "NotoSerif-Regular")):
    pdfmetrics.registerFont(TTFont(alias, str(FONT_DIR / f"{font}.ttf")))
PPT_FONTS = {"Sans": ("Noto Sans", False), "Bold": ("Noto Sans", True), "Serif": ("Noto Serif", False)}
CREAM, PAPER, BROWN, MUTED = "#f8f4ed", "#fffcf7", "#3f2d23", "#6e5d4e"
GOLD, LINE, GREEN, RED = "#916435", "#e1d3c2", "#55724e", "#a34e41"
W, H = 960, 540


def rgb(color):
    return RGBColor.from_string(color.lstrip("#").upper())


def inch(points):
    return Inches(points / 72)


def wrap(text, width, size, font):
    result = []
    for paragraph in str(text).split("\n"):
        line = ""
        for word in paragraph.split():
            candidate = (line + " " + word).strip()
            if line and pdfmetrics.stringWidth(candidate, font, size) > width:
                result.append(line)
                line = word
            else:
                line = candidate
        result.append(line)
    return result


class Deck:
    def __init__(self, name, count):
        self.name, self.count = name, count
        self.ed = Presentation()
        self.ed.slide_width, self.ed.slide_height = inch(W), inch(H)
        self.pdf = canvas.Canvas(str(OUT / f"{name}.pdf"), pagesize=(W,H))
        self.pdf.setTitle(name.replace("_", " "))
        self.pdf.setAuthor("SAFIA SENTINEL")
        self.ed.core_properties.title = name.replace("_", " ")
        self.ed.core_properties.author = "SAFIA SENTINEL"
        self.index = 0
        self.page = None

    def start(self, tag, notes=""):
        if self.index:
            self.pdf.showPage()
        self.index += 1
        self.page = self.ed.slides.add_slide(self.ed.slide_layouts[6])
        self.page.notes_slide.notes_text_frame.text = notes
        self.rect(0, 0, W, H, CREAM)
        self.text(44, 30, 710, tag, 10, "Bold", GOLD)
        self.text(814, 30, 110, "SAFIA SENTINEL", 9, "Bold", BROWN)
        self.line(44, 493, 917, 493, LINE)
        self.text(44, 504, 300, "CARE BEFORE FAILURE", 8, "Bold", GOLD)
        self.text(864, 504, 55, f"{self.index:02d} / {self.count:02d}", 9, "Bold", MUTED)

    def rect(self, x, y, w, h, color, edge=None, radius=0):
        shape = self.page.shapes.add_shape(MSO_SHAPE.ROUNDED_RECTANGLE if radius else MSO_SHAPE.RECTANGLE,
                                          inch(x), inch(y), inch(w), inch(h))
        if radius:
            shape.adjustments[0] = min(.15, radius / min(w,h))
        shape.fill.solid()
        shape.fill.fore_color.rgb = rgb(color)
        shape.line.fill.background() if edge is None else self._shape_line(shape, edge, .7)
        self.pdf.setFillColor(HexColor(color))
        self.pdf.setStrokeColor(HexColor(edge or color))
        self.pdf.setLineWidth(.7)
        if radius:
            self.pdf.roundRect(x, H-y-h, w, h, radius, fill=1, stroke=int(edge is not None))
        else:
            self.pdf.rect(x, H-y-h, w, h, fill=1, stroke=int(edge is not None))

    def _shape_line(self, shape, color, width):
        shape.line.color.rgb = rgb(color)
        shape.line.width = Pt(width)

    def line(self, x, y, x2, y2, color=LINE, width=1):
        connector = self.page.shapes.add_connector(MSO_CONNECTOR.STRAIGHT, inch(x), inch(y), inch(x2), inch(y2))
        self._shape_line(connector, color, width)
        self.pdf.setStrokeColor(HexColor(color))
        self.pdf.setLineWidth(width)
        self.pdf.line(x, H-y, x2, H-y2)

    def text(self, x, y, width, text, size, font="Sans", color=MUTED, link=None):
        lines = wrap(text, width-2, size, font)
        leading = size * 1.31
        self.pdf.setFont(font, size)
        self.pdf.setFillColor(HexColor(color))
        for num, line in enumerate(lines):
            position = y + leading*num
            shape = self.page.shapes.add_textbox(inch(x), inch(position), inch(width+4), inch(leading+2))
            frame = shape.text_frame
            frame.margin_left = frame.margin_right = frame.margin_top = frame.margin_bottom = 0
            frame.vertical_anchor = MSO_ANCHOR.TOP
            frame.word_wrap = False
            run = frame.paragraphs[0].add_run()
            run.text = line
            run.font.name, run.font.bold = PPT_FONTS[font]
            run.font.size = Pt(size)
            run.font.color.rgb = rgb(color)
            if link:
                run.hyperlink.address = link
            baseline = H-position-size
            self.pdf.drawString(x, baseline, line)
            if link:
                self.pdf.linkURL(link, (x, baseline-2, x+pdfmetrics.stringWidth(line,font,size),baseline+size), relative=0)
        return y+len(lines)*leading

    def image(self, file, x, y, w, h, trim=False):
        source = Image.open(file).convert("RGBA")
        if trim:
            sw, sh = source.size
            source = source.crop((int(sw * .115), int(sh * .025), int(sw * .885), int(sh * .975)))
        ratio = min(w/source.width, h/source.height)
        width, height = source.width*ratio, source.height*ratio
        left, top = x+(w-width)/2, y+(h-height)/2
        buf = BytesIO()
        source.save(buf, format="PNG")
        buf.seek(0)
        self.page.shapes.add_picture(buf, inch(left), inch(top), inch(width), inch(height))
        self.pdf.drawImage(ImageReader(source), left, H-top-height, width, height, mask="auto")

    def heading(self, title, lead="", width=858, size=40, y=62):
        end = self.text(44, y, width, title, size, "Serif", BROWN)
        return self.text(45, end+8, width, lead, 15, "Sans", MUTED) if lead else end

    def finish(self):
        self.pdf.save()
        self.ed.save(OUT / f"{self.name}.pptx")


def mark_file():
    mark = OUT / "assets" / "sentinel-mark.png"
    image = Image.new("RGB", (256, 256), "#372821")
    draw = ImageDraw.Draw(image)
    path = [(128,40),(196,68),(196,120),(186,160),(161,192),(128,216),(95,192),(70,160),(60,120),(60,68),(128,40)]
    draw.line(path, fill="#e1bb79", width=9, joint="curve")
    draw.line([(68,124),(100,124),(116,92),(136,152),(152,124),(188,124)], fill="#e1bb79", width=9, joint="curve")
    image.save(mark)
    return mark


def logos(deck, x, y, size=40):
    deck.image(ROOT / "frontend/public/safia.png", x,y,size,size)
    deck.image(OUT / "assets/sentinel-mark.png", x+size+11,y,size,size)
    deck.text(x+2*size+21,y+size*.27,180,"SENTINEL",15,"Bold",BROWN)


def tile(deck, x, y, w, h, number, title, description="", accent=GOLD):
    deck.rect(x,y,w,h,PAPER,LINE,10)
    deck.text(x+14,y+12,w-28,number,10,"Bold",accent)
    end=deck.text(x+14,y+33,w-28,title,17,"Bold",BROWN)
    if description:
        deck.text(x+14,end+7,w-28,description,12,"Sans",MUTED)


def tiles(deck, items, y=265, h=116):
    w = (870 - 12*(len(items)-1)) / len(items)
    for index, item in enumerate(items):
        title, detail = item if isinstance(item, tuple) else (item, "")
        tile(deck, 44+index*(w+12),y,w,h,f"{index+1:02d}",title,detail,GREEN if index == len(items)-1 else GOLD)


def lead_visual(deck, paired):
    trace = paired[0]["history"]
    t_fail = next(f["time"] for f in trace if f["state"]=="failed")
    t_alert = next(f["time"] for f in paired[1]["history"] if f["state"] in {"warning","critical"})
    t_start = next(f["time"] for f in trace if f["wear"] > 0)
    x0, y0, w, h = 92, 418, 728, 167
    deck.rect(44,214,870,252,PAPER,LINE,10)
    dx = lambda t:x0+w*t/(t_fail+6)
    dy = lambda d:y0-h*d
    deck.rect(dx(t_alert),y0-h,dx(t_fail)-dx(t_alert),h,"#edf3e8")
    for i in range(5):
        y = y0 - i*h/4
        deck.line(x0,y,x0+w,y,LINE,.65)
        deck.text(59,y-7,30,f"{i/4:g}",8,"Sans",MUTED)
    for left, right in zip(trace, trace[1:]):
        if right["time"] > t_fail:
            break
        deck.line(dx(left["time"]),dy(left["wear"]),dx(right["time"]),dy(right["wear"]),GOLD,2.4)
    for value,label,color in ((t_start,"Деградация",GOLD),(t_alert,"Предупреждение",GREEN),(t_fail,"Отказ",RED)):
        deck.line(dx(value),y0,dx(value),y0-h,color,1.35)
        deck.text(dx(value)-44,y0-h-22,132,f"{label} · {value:g} с",9,"Bold",color)
    deck.text(93,430,400,"Износ · измерение доступно при разборе симуляции",9,"Sans",MUTED)
    deck.text(585,430,242,f"Окно в этом прогоне · {t_fail-t_alert:g} с",11,"Bold",GREEN)


def stats_visual(deck, record, *, bars=False):
    method = record["methods"]["SANN"]
    vals = ((f"{method['early']} / {method['failures']}","Ранние предупреждения"),
            (f"{method['false_positive_rate']*100:.1f}%","FPR по эпизодам"),
            (f"{method['lead']['median']:g} с","Медиана lead time"),
            (f"{record['inference_us']['mean']:.1f} мкс","Средний CPU forward pass"))
    for index,(value,label) in enumerate(vals):
        x=44+index*219
        deck.rect(x,214,207,69,PAPER,LINE,8)
        deck.text(x+12,223,185,value,21,"Serif",GREEN)
        deck.text(x+12,253,185,label,10,"Bold",MUTED)
    if bars:
        deck.text(45,299,320,"Доля эпизодов, %",11,"Bold",BROWN)
        deck.rect(425,305,9,8,GREEN,radius=2)
        deck.text(439,301,160,"Раннее обнаружение",10,"Sans",MUTED)
        deck.rect(600,305,9,8,"#bf905c",radius=2)
        deck.text(615,301,180,"Ложная тревога",10,"Sans",MUTED)
        for row,(name,m) in enumerate(record["methods"].items()):
            y=327+row*21
            deck.text(45,y+1,157,name,10,"Bold" if name=="SANN" else "Sans",BROWN)
            deck.rect(216,y,590,8,"#eae2d7",radius=2)
            deck.rect(216,y,590*m["recall"],8,GREEN,radius=2)
            deck.rect(216,y+9,590*m["false_positive_rate"],5,"#bf905c",radius=2)
            deck.text(818,y-1,100,f"{m['recall']*100:.1f} / {m['false_positive_rate']*100:.1f}",9,"Bold",MUTED)
        return
    deck.text(45,303,320,"Метод",10,"Bold",GOLD)
    deck.text(365,303,130,"Ранние",10,"Bold",GOLD)
    deck.text(490,303,140,"Пропуски",10,"Bold",GOLD)
    deck.text(625,303,190,"Ложные тревоги",10,"Bold",GOLD)
    for index,(name,m) in enumerate(record["methods"].items()):
        y=323+index*23
        deck.line(44,y-2,914,y-2,LINE,.7)
        for x,value in ((45,name),(365,m["early"]),(490,m["missed"]),(625,m["false_alerts"])):
            deck.text(x,y+2,190,value,11,"Bold" if name=="SANN" else "Sans",GREEN if name=="SANN" else BROWN)


def flow_visual(deck, items, *, interruption=False):
    width=(870-(len(items)-1)*27)/len(items)
    for i,text in enumerate(items):
        x=44+i*(width+27)
        inactive=interruption and i>=1
        finish=i==len(items)-1 and not interruption
        fill="#f4e9df" if inactive else "#eaf0e6" if finish else PAPER
        edge="#d5b09d" if inactive else LINE
        deck.rect(x,245,width,83,fill,edge,10)
        deck.text(x+12,274,width-24,text,16,"Bold",RED if inactive else GREEN if finish else BROWN)
        if i+1<len(items):
            at=x+width+2
            color=RED if interruption and i==0 else GOLD
            deck.line(at,286,at+19,286,color,1.5)
            deck.line(at+13,280,at+19,286,color,1.5)
            deck.line(at+13,292,at+19,286,color,1.5)
    if interruption:
        deck.text(45,365,860,"При остановке участка выпуск держится, пока хватает запаса в буферах.",15,"Bold",RED)


def economy_visual(deck, paired):
    x,y=50,236
    scale=560/max(item["cost"] for item in paired)
    for index,(name,item) in enumerate(zip(("Аварийный ремонт","Плановое обслуживание"), paired)):
        deck.text(x,y,850,name,15,"Bold",BROWN)
        deck.rect(x,y+28,item["cost"]*scale,15,"#b27754" if index==0 else GREEN,radius=3)
        deck.text(x+item["cost"]*scale+13,y+24,200,f"{item['cost']:,} UZS".replace(","," "),13,"Bold",BROWN)
        y+=73
    deck.text(46,393,862,"Тестомес MX-02 · один синтетический прогон · условные суммы",11,"Bold",GOLD)
    deck.text(46,423,862,"Для SAFIA нужны фактическая стоимость часа простоя, ремонт, выпуск, датчики и стоимость ложной тревоги.",13)


def main_deck(slides, record, paired):
    deck=Deck("SENTINEL_MAIN",len(slides))
    for item in slides:
        kind=item["type"]
        deck.start(item["tag"],item["notes"])
        if kind in ("cover","demo"):
            y=deck.heading(item["title"],item["lead"],width=393,size=32 if kind=="cover" else 36,y=128 if kind=="cover" else 105)
            deck.rect(448,99,466,314,PAPER,LINE,12)
            deck.image(OUT / "assets/factory.png",453,105,456,302,trim=True)
            if kind=="cover":
                logos(deck,45,max(y+35,330),40)
            else:
                deck.rect(45,max(y+19,361),205,37,BROWN,radius=6)
                deck.text(55,max(y+28,370),183,"Открыть демо  →",13,"Bold",PAPER,link="http://127.0.0.1:8010/demo")
            continue
        if kind=="final":
            deck.heading(item["title"],item["lead"],width=870,size=43,y=122)
            logos(deck,44,379,50)
            continue
        deck.heading(item["title"],item["lead"],size=38)
        if kind=="chain":
            flow_visual(deck,item["items"],interruption=item["tag"]=="ПРОБЛЕМА")
        elif kind=="lead":
            lead_visual(deck,paired)
        elif kind=="results":
            stats_visual(deck,record,bars=True)
        elif kind=="neural":
            deck.rect(44,221,442,153,PAPER,LINE,12)
            deck.text(65,241,390,"h = ReLU(z − τ)",38,"Serif",BROWN)
            deck.text(65,305,390,"z = 2,50 · τ = 1,25",16,"Sans",BROWN)
            deck.text(65,335,390,"Активация = 1,25",15,"Bold",GREEN)
            deck.rect(506,221,408,153,"#eaf0e6",LINE,12)
            deck.text(525,233,370,"Фрагмент первого слоя",14,"Bold",GREEN)
            deck.text(535,257,345,"Матрица W                    Bias",11,"Bold",GOLD)
            entries=[("+1","0","−1,20"),("−1","0","−1,20"),("0","+1","−1,30"),("0","−1","−1,30")]
            for j,row in enumerate(entries):
                for k,value in enumerate(row):
                    deck.text(547+k*73,277+j*19,65,value,13,"Bold" if value!="0" else "Sans",BROWN)
            deck.text(45,404,352,"Интерактивный разбор весов  →",13,"Bold",GOLD,link="http://127.0.0.1:8010/network")
        elif kind=="physics":
            tiles(deck,list(zip(item["items"],["Тепловая инерция, нагрузка и теплоотвод","Оборотная энергия и оконный FFT","Остаток тока и скорости относительно нагрузки"])),243,137)
        elif kind=="economy":
            economy_visual(deck,paired)
        elif kind=="integration":
            tiles(deck,list(zip(item["items"],["Сигнал риска и предложенное окно диагностики","Перепланирование после утверждения окна"])),230,140)
            deck.text(45,408,870,"Предложение по архитектуре обмена событиями",12,"Bold",GOLD)
        else:
            tiles(deck,item["items"],241,112)
    deck.finish()


def appendix(record, paired):
    deck=Deck("SENTINEL_TECHNICAL_APPENDIX",9)
    deck.start("TECHNICAL APPENDIX","Сопроводительные материалы для технических вопросов жюри.")
    deck.heading("Как устроен SENTINEL","Вычислительный протокол, архитектура, результаты и промышленный пилот.",size=49,y=113)
    logos(deck,44,377,48)
    deck.start("ФИЗИЧЕСКАЯ МОДЕЛЬ")
    deck.heading("Симулятор измеряемых сигналов")
    tiles(deck,[("Тепловой баланс","C dT/dt = Q − h(T − Tₑₙᵥ). Точное дискретное решение при постоянных коэффициентах."),
                ("Вибрация","Гармоники f и 2f, внепорядковая компонента и шум. 512 Гц, 256 отсчётов, окно Ханна."),
                ("Электрическая часть","I = P / (√3 U cos φ). Привод и трение изменяют ток, обороты и нагрев.")],184,163)
    deck.text(46,381,845,"Скрытый износ d растёт при работе. Отказ наступает при d = 1 или достижении критической температуры.",15,"Sans",MUTED)
    deck.start("12 → 24 → 6 → 1")
    deck.heading("Детерминированный forward pass")
    tiles(deck,[("Нормализация","μ и σ из профиля и рабочего режима."),
                ("Отклонения","±1 на диагоналях, bias −τ. ReLU."),
                ("Сигнатуры","c / Σc. Bias −0,18. Шесть гипотез."),
                ("Агрегация","Вес 0,19. 100 · (1 − exp(−x)).")],191,142)
    deck.text(46,370,850,"Параметры фиксированы. Временные признаки составляют сглаженную производную и тепловой остаток.",14)
    deck.text(46,418,850,"Три такта для повышения статуса. Пять для понижения. Пороги повышения 20 / 39 / 70.",13,"Bold",GOLD)
    deck.start("ВОСПРОИЗВОДИМЫЙ ПРОТОКОЛ")
    deck.heading("Единый вход для шести детекторов")
    tiles(deck,[("Пять профилей","Тестомес, печь, конвейер, привод и охлаждение."),
                ("18 случаев","Нагрузка, разная скорость износа, отклонение теплоёмкости, пропуски и шум."),
                ("30 seed","Одинаковые входы в каждом эпизоде. Отказ в физической модели без вмешательства.")],183,154)
    deck.text(45,370,870,"Окно предупреждения = время отказа − время первого корректного предупреждения.",16,"Bold",GREEN)
    deck.text(45,413,870,"Случаи без физического отказа входят в знаменатель FPR. Сигнал о нарушении измерений может быть полезен при диагностике.",13)
    deck.start("РЕЗУЛЬТАТЫ · СИНТЕТИЧЕСКИЕ ДАННЫЕ")
    deck.heading("Ложные тревоги и пропуски",f"{record['runs']} эпизодов · {record['seeds']} seed на конфигурацию · SANN {record['version']}")
    stats_visual(deck,record)
    deck.start("ПО ПРОФИЛЯМ И СЦЕНАРИЯМ")
    deck.heading("Где сохраняется неопределённость")
    for i,(name,m) in enumerate(record["devices"].items()):
        y=175+i*42
        deck.line(44,y-4,915,y-4)
        deck.text(48,y,180,name,13,"Bold",BROWN)
        deck.text(235,y,230,f"{m['early']} из {m['failures']} ранних",13)
        deck.text(470,y,185,f"{m['missed']} пропусков",13)
        deck.text(675,y,235,f"Lead median {m['lead']['median']:g} с",13,"Bold",GREEN)
    miss = record["cases"]["overheat"]["missed"]
    deck.text(46,418,865,f"Перегрев двигателя дал {miss} пропусков. Отключение временных признаков увеличило число пропусков.",14,"Bold",GOLD)
    deck.start("ПАРНОЕ СРАВНЕНИЕ")
    deck.heading("Тестомес MX-02 и подшипник","Один фактический синтетический прогон. Суммы — сценарные UZS.")
    sides=[]
    for name,result in zip(("Реактивный ремонт","SANN и плановое действие"),paired):
        sides.append((name,f"Отказов {result['failures']} · простой {result['planned']+result['unplanned']:g} с · затраты {result['cost']:,} UZS".replace(","," ")))
    tiles(deck,sides,216,149)
    deck.text(46,395,869,"Совпадающее действие устраняет дефект в симуляции. Неподходящее действие оставляет деградацию.",15)
    deck.start("КАЛИБРОВКА И ОГРАНИЧЕНИЯ")
    deck.heading("Подготовка к измерениям на участке")
    tiles(deck,[("Паспорта и режимы","Собрать номиналы, циклы, загрузку и санитарные паузы."),
                ("Проверка сигналов","Выбрать места крепления датчиков, частоту и метки времени."),
                ("Теневой пилот","Согласовать критерии, сравнить с журналом, проверить экономику.")],181,139)
    deck.text(46,365,870,"Показатели симулятора относятся к ускоренным сценариям. Вероятность и срок службы потребуют независимой проверки.",14)
    deck.text(46,411,870,"Решение о техническом обслуживании принимает ответственный сотрудник.",13,"Bold",GREEN)
    deck.start("ИНТЕГРАЦИЯ И ВОСПРОИЗВОДИМОСТЬ")
    deck.heading("Интерфейсы для пилота")
    tiles(deck,[("SENTINEL","Идентификатор, событие, гипотеза, журнал и рекомендуемое окно."),
                ("PHOENIX","Предложенный адаптер передаёт операторское окно планировщику."),
                ("Артефакты","weights.json, model_state.pt, episodes.csv и maintenance.csv.")],181,145)
    deck.text(46,379,870,"Запуск и команды повторения экспериментов описаны в README.md.",14)
    deck.text(46,415,870,"Локальная презентация  →",14,"Bold",GOLD,link="http://127.0.0.1:8010/presentation")
    deck.finish()


if __name__ == "__main__":
    slides = json.loads((ROOT / "frontend/src/slides.json").read_text())
    record = json.loads((ROOT / "results/experiments.json").read_text())
    paired = compare(SANN(), "bearing", "reactive")
    mark_file()
    main_deck(slides,record,paired)
    appendix(record,paired)
