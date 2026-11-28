/* Local, editable PowerPoint builder. Build with pptxgenjs 4.0.1. */
const pptxgen = require('pptxgenjs');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const data = JSON.parse(fs.readFileSync(path.join(root, 'charts/slide_data.json')));
const speaker = JSON.parse(fs.readFileSync(path.join(root, 'assets/speaker-notes.json')));
const W = 13.333333, H = 7.5, left = .58, right = 12.75;
const brand = path.join(root, '../branding');
const tokens = JSON.parse(fs.readFileSync(path.join(brand, 'DESIGN_TOKENS.json')));
const color = key => tokens.color.light[key].slice(1);
const C = {bg:color('background'),panel:color('surface-elevated'),surface:color('surface'),
  rule:color('border'),fg:color('heading'),soft:color('text-secondary'),orange:color('chart-phoenix'),
  blue:color('chart-alternate'),green:color('success'),red:color('danger'),white:color('surface-elevated'),navy:color('surface'),gold:color('accent')};
const sans = 'Manrope', display = tokens.type.display, mono = tokens.type.technical;
const total = (a,b)=>a+b;
const n0 = num => Math.round(num).toLocaleString('ru-RU');
const n1 = num => num.toLocaleString('ru-RU',{minimumFractionDigits:1,maximumFractionDigits:1});
const pct = num => n1(100*num)+'%';
const nums = {
 delta:data.base.economic_loss - data.phoenix.economic_loss,
 delay:data.base.late_fees-data.phoenix.late_fees,
 operations:data.phoenix.cost-data.base.cost,
};
const shot = name => path.join(root,'screenshots',name+'.png');
const chart = name => path.join(root,'charts',name+'.png');
const stand = 'https://t.me/Vericase_bot';

function init(title) {
 const doc = new pptxgen();
 doc.layout='LAYOUT_WIDE';
 doc.author='Команда PHOENIX';
 doc.subject='SAFIA · конкурсная защита инженерного прототипа V0.4';
 doc.title=title;
 doc.lang='ru-RU';
 doc.theme={headFontFace:sans,bodyFontFace:sans,lang:'ru-RU'};
 return doc;
}
function t(s,value,x,y,w,h,opt={}) {
 s.addText(String(value),{x,y,w,h,margin:0,fontFace:sans,fontSize:16,color:C.fg,valign:'mid',breakLine:false,lang:'ru-RU',...opt});
}
function b(s,value,x,y,w,h,opt={}) {t(s,value,x,y,w,h,{bold:true,...opt});}
function m(s,value,x,y,w,h,opt={}) {t(s,value,x,y,w,h,{fontFace:mono,...opt});}
function box(s,x,y,w,h,fill=C.panel,stroke=C.rule) {
 s.addShape('rect',{x,y,w,h,line:{color:stroke,width:.65},fill:{color:fill}});
}
function line(s,x,y,w,color=C.rule,h=.011) {
 s.addShape('rect',{x,y,w,h,line:{transparency:100},fill:{color}});
}
function vline(s,x,y,h,color=C.rule,w=.012) {line(s,x,y,w,color,h);}
function dot(s,x,y,size,color) {s.addShape('ellipse',{x,y,w:size,h:size,line:{transparency:100},fill:{color}});}
function arrow(s,x,y,w,color=C.soft) {s.addShape('line',{x,y,w,h:0,line:{color,width:1.2,beginArrowType:'none',endArrowType:'triangle'}});}
function img(doc,s,file,x,y,w,h) {
 const bytes=fs.readFileSync(file), ratio=bytes.readUInt32BE(16)/bytes.readUInt32BE(20);
 const width=Math.min(w,h*ratio), height=width/ratio;
 s.addImage({path:file,x:x+(w-width)/2,y:y+(h-height)/2,w:width,h:height,altText:path.basename(file)});
}
function mark(s,x,y,k=1) {
 const file=path.join(brand,'phoenix-icon.png');
 s.addImage({path:file,x,y,w:.38*k,h:.38*k,altText:'PHOENIX flame'});
}
function foot(s,num,count,appendix,source) {
 line(s,left,7.05,right-left);
 m(s,appendix?'PHOENIX / ТЕХНИЧЕСКОЕ ПРИЛОЖЕНИЕ':'PHOENIX / КОНКУРСНЫЙ ПРОЕКТ',left,7.12,4.57,.18,{fontSize:8.5,color:C.soft});
 if(source)t(s,source,4.35,7.11,7.7,.19,{fontSize:8.2,color:C.soft,align:'right'});
 m(s,String(num).padStart(2,'0')+' / '+count,12.07,7.11,.69,.19,{fontSize:8.5,align:'right',color:C.soft});
}
function page(doc,num,tag,title,source='',appendix=false) {
 const s=doc.addSlide();s.background={color:C.bg};
 m(s,tag,left,.42,12,.25,{fontSize:10.5,color:C.orange,charSpacing:.7});
 b(s,title,left,.79,12.18,.68,{fontFace:display,fontSize:appendix?32:num===2?29:35});
 foot(s,num,appendix?15:12,appendix,source);
 return s;
}
function note(s,index){s.addNotes(speaker[index-1]);}
function caption(s,txt,x,y,w,opt={}){t(s,txt,x,y,w,.3,{fontSize:10.5,color:C.soft,...opt});}
function panel(s,x,y,w,h,title,desc,color=C.blue,opt={}) {
 box(s,x,y,w,h);
 line(s,x,y,w,color,.022);
 b(s,title,x+.18,y+.17,w-.36,.45,{fontSize:opt.titleSize||17,color:opt.titleColor||C.fg});
 if(desc)t(s,desc,x+.18,y+.73,w-.36,h-.82,{fontSize:opt.size||14,color:C.soft,valign:'top'});
}
function table(s,heads,rows,x,y,widths,{rh=.48,headH=.36,font=12,align=[],highlight=()=>false}={}) {
 const w=widths.reduce(total,0);
 box(s,x,y,w,headH,C.surface);
 let dx=x;
 heads.forEach((head,i)=>{b(s,head,dx+.10,y+.05,widths[i]-.2,headH-.1,{fontSize:font-1,color:C.soft,align:align[i]||'left'}); dx+=widths[i];});
 rows.forEach((row,k)=>{
  const yy=y+headH+k*rh; if(k%2===0)box(s,x,yy,w,rh,C.panel,C.panel);
  let sx=x;
  row.forEach((value,i)=>{
   const active=highlight(k,i);
   t(s,value,sx+.10,yy+.035,widths[i]-.2,rh-.07,{fontSize:font,bold:active,color:active?C.orange:C.fg,align:align[i]||'left'});
   sx+=widths[i];
  });
  line(s,x,yy+rh,w);
 });
}
function uiShot(doc,s,name,x,y,w,h) {
 box(s,x-.012,y-.012,w+.024,h+.024,C.panel);
 img(doc,s,shot(name),x,y,w,h);
}
function chartImage(doc,s,name,x,y,w,h) {box(s,x,y,w,h,C.panel,C.panel);img(doc,s,chart(name),x,y,w,h);}
function twoByTwo(s,cards) {
 cards.forEach((value,i)=>{const x=left+(i%2)*6.19,y=1.63+Math.floor(i/2)*2.48;panel(s,x,y,5.97,2.22,...value);});
}
function flow(s,values,x,y,w,h,accentIndex=0,style={}) {
 const gap=.21, step=(w-gap*(values.length-1))/values.length;
 values.forEach((value,i)=>{
  const bx=x+i*(step+gap), color=i===accentIndex?(style.accent||C.orange):(style.normal||C.blue);
  box(s,bx,y,step,h,C.panel,i===accentIndex?color:C.rule);
  dot(s,bx+.14,y+.19,.085,color);
  b(s,value,bx+.14,y+.42,step-.27,h-.54,{fontSize:style.font||15,valign:'top'});
  if(i<values.length-1)arrow(s,bx+step+.013,y+h/2,gap-.021,C.soft);
 });
}
function gantt(s,order,x,y,w,label,fill) {
 const durations={A:20,B:15,C:10};
 m(s,label,x,y-.42,w,.28,{fontSize:11.5,color:C.soft});
 let offset=0;
 for(const key of order) {
  const ww=durations[key]*w/45;
  box(s,x+offset,y,ww-.024,.48,key==='A'?fill:C.navy,key==='A'?fill:C.rule);
  b(s,key,x+offset,y+.04,ww-.02,.35,{align:'center',fontSize:15,color:key==='A'?C.bg:C.fg});
  offset+=ww;
 }
 for(const time of [0,15,30,45]) {
  const tx=x+w*time/45;vline(s,tx,y+.51,.06,C.soft);
  m(s,time,tx-(time===45?.22:0),y+.61,.26,.2,{fontSize:9.5,color:C.soft});
 }
}
function nav(s,items) {
 items.forEach(([label,num],i)=> {
  const x=left+i*2.46;
  box(s,x,6.52,2.34,.32,C.surface);
  t(s,label,x+.08,6.56,2.19,.22,{fontSize:9.3,color:C.blue,hyperlink:{slide:num}});
 });
}

const main=init('PHOENIX · основная конкурсная презентация');
{
 const s=main.addSlide();s.background={color:C.bg};
 mark(s,.63,.56,1.38);
 m(s,'WARM INTELLIGENCE',1.23,.65,5.8,.21,{color:C.orange,fontSize:11,charSpacing:1.7});
 b(s,'PHOENIX',.58,1.35,6.8,1.25,{fontFace:display,fontSize:77,charSpacing:-.5});
 t(s,'Интеллектуальная устойчивость\nпроизводства',.62,2.86,5.75,.98,{fontFace:display,fontSize:27,color:C.fg});
 line(s,.63,4.26,.73,C.gold,.034);
 t(s,'Точность производства.\nЗабота в каждой детали.',.62,4.61,5.35,1.02,{fontSize:21,color:C.soft,valign:'top'});
 caption(s,'Конкурсный инженерный проект для SAFIA',.63,6.33,6.3,{fontSize:13});
 img(main,s,path.join(brand,'factory-cover.png'),5.73,1.07,7.59,5.18);
 caption(s,'Концептуальная кондитерская фабрика',7.02,5.87,5.18,{align:'right'});
 foot(s,1,12,false,'PHOENIX V0.4 · инженерный прототип');note(s,1);
}
{
 const s=page(main,2,'01  /  ПРОБЛЕМА','Одна поломка меняет весь производственный план','Источник · предоставленный учебный кейс SAFIA');
 const r=[['≈95%','работы ранее выполнялось вручную'],['≈50%','процессов впоследствии автоматизировано']];
 r.forEach(([value,text],i)=>{const x=left+i*6.19;box(s,x,1.7,5.97,1.36,C.panel);m(s,value,x+.2,1.91,1.88,.65,{fontSize:35,color:i?C.orange:C.fg});t(s,text,x+2.04,1.91,3.52,.65,{fontSize:17,color:C.soft});});
 caption(s,'Доли относятся к разным показателям учебного кейса.',left,3.11,12);
 flow(s,['Тестомес\nОтказ','Печь\nОжидание','Упаковка\nОчередь','Отгрузка\nЗадержка','Магазины\nРиск недопоставки'],left,3.76,right-left,1.30,0,{accent:C.red,font:14.5});
 b(s,'Сбой одного участка меняет график всей смены.',left,5.55,12.0,.57,{fontSize:25});
 note(s,2);
}
{
 const s=page(main,3,'02  /  РЕАКЦИЯ НА ОТКАЗ','Пересчитать план во время простоя','Концептуальное сравнение процессов');
 b(s,'Ручной разбор ситуации',left,1.69,10,.39,{fontSize:20});
 flow(s,['Получить\nсигнал','Собрать\nсостояние','Сверить\nограничения','Изменить\nочередь'],left,2.19,12.05,1.03,-1,{normal:C.soft,font:15});
 b(s,'Пересчёт PHOENIX',left,3.55,10,.38,{fontSize:20,color:C.blue});
 flow(s,['Получить\nтот же сигнал','Зафиксировать\nисполнение','Проверить\nальтернативы','Предложить\nдопустимый план'],left,4.05,12.05,1.03,2,{accent:C.orange,font:15});
 t(s,'Диспетчер получает допустимый план и оценку ущерба до применения.',left,5.57,12,.44,{fontSize:19});
 caption(s,'Действующий процесс SAFIA предстоит проверить перед пилотом.',left,6.29,12);note(s,3);
}
{
 const s=page(main,4,'03  /  ПРОДУКТ','Работающий прототип','Захват локальной сборки V0.4 · синтетическая фабрика');
 uiShot(main,s,'01-overview',left,1.59,8.56,5.30);
 panel(s,9.39,1.61,3.36,1.49,'Видит смену','Очереди, операции и состояние оборудования.');
 panel(s,9.39,3.28,3.36,1.49,'Считает варианты','Окна ресурсов и допустимые назначения.',C.orange);
 panel(s,9.39,4.95,3.36,1.56,'Объясняет решение','Прогноз, факт выпуска и сравнение планов.');
 note(s,4);
}
{
 const s=page(main,5,'04  /  АРХИТЕКТУРА','От события к новому расписанию','ARCHITECTURE.md · MATHEMATICAL_MODEL.md');
 panel(s,left,1.80,3.58,2.83,'Снимок фабрики','Партии, сроки и маршруты\nОборудование и персонал\nПростои и затраты',C.blue,{size:16});
 arrow(s,4.25,3.03,.38);
 panel(s,4.74,1.80,3.78,2.83,'Поиск CP-SAT','Фиксирует выполненное\nПроверяет совместимость\nИщет план с меньшей целью',C.orange,{size:16});
 arrow(s,8.61,3.03,.38);
 panel(s,9.10,1.80,3.65,2.83,'Решение для смены','Назначения и сроки\nОбъём и ожидаемые потери\nНезависимая проверка',C.blue,{size:15});
 [['domain/model.py',left],['optimization/cp_sat.py',4.74],['optimization/validator.py',9.10]].forEach(([module,x])=>{
  m(s,module,x+.17,4.27,3.27,.19,{fontSize:8.5,color:C.soft});
 });
 box(s,left,5.07,12.17,1.26,C.surface);
 dot(s,.82,5.41,.11,C.red);b(s,'MX-01 недоступен',1.02,5.27,3.02,.37,{fontSize:16});
 arrow(s,4.15,5.48,.54,C.blue);
 b(s,'Совместимая операция → MX-02',4.97,5.27,6.25,.37,{fontSize:18,color:C.blue});
 caption(s,'Пример допустимого переназначения при доступном ресурсе и персонале.',1.02,5.84,11);
 note(s,5);
}
{
 const s=page(main,6,'05  /  МАТЕМАТИКА','Математика, которая управляет сменой','Учебный пример одной машины · минуты');
 box(s,left,1.65,5.59,4.89,C.panel);
 b(s,'Взвешенное опоздание',.79,1.88,5.13,.43,{fontSize:21});
 m(s,'L(x) = Σᵢ wᵢ max(0, Cᵢ − Dᵢ)',.79,2.46,5.12,.40,{fontSize:18,color:C.blue});
 m(s,'x* ∈ argmin L(x),   x ∈ Ω',.79,3.01,5.12,.40,{fontSize:17.5,color:C.orange});
 t(s,'Cᵢ — завершение · Dᵢ — дедлайн\nwᵢ — приоритет · Ω — допустимые планы',.79,3.61,5.13,.64,{fontSize:13,color:C.soft});
 table(s,['Партия','Время','Срок','Вес'],[['A','20','30','5'],['B','15','40','2'],['C','10','45','1']],.80,4.44,[1.21,1.22,1.22,1.18],{rh:.37,headH:.34,font:12});
 gantt(s,['C','B','A'],6.52,2.13,5.92,'Исходный порядок • Loss 75',C.red);
 gantt(s,['A','B','C'],6.52,3.88,5.92,'Новый порядок • Loss 0',C.green);
 b(s,'45 минут в обоих планах',6.52,5.24,6.05,.45,{fontSize:24});
 t(s,'Партии уложились в сроки после изменения очереди.',6.52,5.80,6.04,.51,{fontSize:14.6,color:C.soft,valign:'top'});
 note(s,6);
}
{
 const s=main.addSlide();s.background={color:C.bg};
 m(s,'06  /  LIVE DEMONSTRATION',left,.48,12,.24,{fontSize:11,color:C.orange});
 b(s,'Что произойдёт при поломке?',left,.88,12.15,.79,{fontFace:display,fontSize:44});
 t(s,'Одинаковая фабрика. Одинаковая поломка. Разные решения.',left,1.84,12.10,.39,{fontSize:20,color:C.soft});
 uiShot(main,s,'04c-demo-focused',left,2.41,7.05,4.41);
 b(s,'Какое оборудование остановим?',7.94,2.46,4.72,.70,{fontSize:25});
 dot(s,8.0,3.49,.08,C.soft);b(s,'BASELINE FACTORY',8.22,3.28,4.22,.38,{fontFace:display,fontSize:17});caption(s,'Адаптивное правило EDD',8.22,3.69,4.42);
 dot(s,8.0,4.26,.08,C.orange);b(s,'PHOENIX FACTORY',8.22,4.06,4.22,.38,{fontFace:display,fontSize:17});caption(s,'CP-SAT · динамический пересчёт',8.22,4.46,4.42);
 box(s,7.96,5.15,4.62,.64,C.gold,C.gold);
 b(s,'Открыть демо в Telegram',8.12,5.26,4.27,.36,{fontSize:18,color:C.fg,hyperlink:{url:stand}});
 caption(s,'В боте нажмите «Открыть PHOENIX».',8.01,5.98,4.60);
 caption(s,'Резервный MP4 входит в папку demo/.',8.01,6.34,4.61);
 foot(s,7,12,false,'Снимок интерфейса · синтетическая фабрика');note(s,7);
}
{
 const s=page(main,8,'07  /  РЕЗУЛЬТАТЫ СИМУЛЯЦИИ','Что показывают эксперименты','aggregated_results.csv · scenario_results.json · синтетические данные');
 t(s,'420 прогонов · 30 парных входов · 3 семейства × 10 seeds',left,1.49,12.12,.37,{fontSize:18,color:C.soft});
 box(s,left,2.00,7.40,3.77,C.panel);
 b(s,'Средние потери · 8 адаптивных стратегий',.79,2.17,6.98,.35,{fontSize:16});
 const xmin=2.38, width=4.12, cap=26000;
 for(const tick of [0,10000,20000]){
  const xx=xmin+width*tick/cap;vline(s,xx,2.79,2.52);
  m(s,tick===0?'0':(tick/1000)+'k',xx,5.37,.43,.19,{fontSize:9,color:C.soft});
 }
 data.ids.forEach((key,i)=>{
  const y=2.73+i*.312,value=data.means[key].economic_loss;
  b(s,data.labels[key],.80,y,1.49,.26,{fontSize:11.5});
  line(s,xmin,y+.047,width*value/cap,key==='cp_sat'?C.orange:key==='hybrid'?C.blue:C.soft,.171);
  m(s,n0(value),xmin+width*value/cap+.09,y,.96,.25,{fontSize:10.6,color:key==='cp_sat'?C.orange:C.fg});
 });
 caption(s,'UZS, меньше — лучше',5.97,5.40,1.72,{align:'right'});
 box(s,8.19,2.00,4.56,3.77,C.panel);
 b(s,'Один отказ тестомеса',8.36,2.17,4.23,.34,{fontSize:18});
 caption(s,'EDD → CP-SAT · по 253 изделия',8.36,2.55,4.08,{fontSize:10.5});
 table(s,['Показатель','EDD','CP-SAT'],[['Взвеш. опоздание','1 147','783'],['Партии вовремя','0%','37,5%'],['Потери, UZS','66 844','43 105']],8.34,2.96,[2.02,1.07,1.14],{headH:.35,rh:.44,font:11,align:['left','right','right'],highlight:(_,i)=>i===2});
 m(s,'−35,5%',8.36,4.78,1.76,.45,{fontSize:23,color:C.green});
 t(s,'модельных потерь',10.04,4.83,2.45,.31,{fontSize:13,color:C.soft});
 caption(s,'Обе стратегии FEASIBLE · бюджет 2 с',8.37,5.40,4.18);
 const kpis=[['FIFO','Лидер по средним потерям'],['30,7 / 28,7%','Партии вовремя · CP-SAT / FIFO'],
             ['259 / 3 мс','Средний максимум пересчёта'],['100 / 100%','Допустимые решения · CP-SAT / FIFO']];
 kpis.forEach(([value,label],i)=>{
  const x=.62+i*3.06;box(s,x,5.95,2.93,.83,C.surface);
  m(s,value,x+.13,6.07,2.67,.28,{fontSize:15.5,color:i===0?C.fg:C.blue});
  caption(s,label,x+.13,6.44,2.67,{fontSize:8.7});
 });
 const interval = data.pair_fifo.delta.ci95.map(n0).join(' … ');
 t(s,'FIFO − CP-SAT · 95% парный интервал '+interval+' UZS',left,6.80,12.15,.20,{fontSize:9.6,color:C.soft});
 note(s,8);
}
{
 const s=page(main,9,'08  /  ПОВТОРЯЕМОСТЬ','Как проверяли модель','AUDIT_REPORT.md · stress_results.csv · ablation_results.csv');
 panel(s,left,1.68,5.84,1.42,'Независимая допустимость','Валидатор ограничений и сверка с полным перебором.');
 panel(s,left,3.24,5.84,1.42,'Одинаковая доступная информация','Оценка ремонта общая. Фактический срок раскрывается при событии.',C.orange);
 panel(s,left,4.80,5.84,1.55,'Повторяемые проверки','51 стресс-прогон · 21 абляционный · 31 тест backend.',C.blue);
 box(s,6.67,1.68,6.08,4.67,C.panel);
 caption(s,'СЕРТИФИКАТ ДЕФИЦИТА МОЩНОСТИ',6.92,1.94,5.5,{fontSize:11.2});
 m(s,'93 > 79',6.90,2.34,5.38,.78,{fontSize:46,color:C.orange});
 t(s,'Минуты работы оператора печей\nк 79-й минуте смены',6.92,3.25,5.32,.64,{fontSize:18});
 line(s,6.91,4.18,5.57);
 b(s,'5 из 8 партий вовремя',6.92,4.47,5.53,.45,{fontSize:24});
 t(s,'Доказанный верхний предел даже без поломки. У одной партии запас −4 минуты.',6.92,5.09,5.42,.75,{fontSize:15,color:C.soft});
 note(s,9);
}
{
 const s=page(main,10,'09  /  ЭКОНОМИКА','Экономика без обещаний','scenario_results.json · расчётные суммы одного синтетического случая');
 box(s,left,1.65,6.28,4.97,C.panel);
 b(s,'Разница в потере за один случай',.78,1.82,5.91,.44,{fontSize:18});
 const baseY=5.50, height=2.52, u=height/70000;
 const x=[1.02,2.46,3.90,5.34], heights=[data.base.economic_loss,nums.delay,nums.operations,data.phoenix.economic_loss];
 const starts=[0,data.base.economic_loss-nums.delay,data.phoenix.economic_loss-nums.operations,0];
 const label=['EDD','Штрафы','Расходы','CP-SAT'];
 for(let i=0;i<4;i++){
  const y=baseY-(starts[i]+heights[i])*u;
  line(s,x[i],y,.85,[C.soft,C.green,C.red,C.orange][i],Math.max(.024,heights[i]*u));
  m(s,(i===1?'−':i===2?'+':'')+n0(heights[i]),x[i]-.16,y-.30,1.18,.26,{fontSize:11,color:i===1?C.green:i===2?C.red:C.fg,align:'center'});
  t(s,label[i],x[i]-.23,5.64,1.31,.26,{fontSize:10.5,color:C.soft,align:'center'});
  if(i<3)line(s,x[i]+.85,baseY-(i===0?data.base.economic_loss:i===1?data.base.economic_loss-nums.delay:data.phoenix.economic_loss)*u,.59,C.rule);
 }
 m(s,n0(nums.delta)+' UZS предотвращённых потерь',.81,6.09,5.75,.25,{fontSize:12,color:C.blue});
 box(s,7.08,1.65,5.67,4.97,C.panel);
 b(s,'Три сценария пилота',7.26,1.83,5.27,.36,{fontSize:18});
 t(s,'Чистый эффект = случаи × эффект × доля − OPEX\nОкупаемость = CAPEX / чистый эффект',7.26,2.35,5.13,.62,{fontSize:13.1,color:C.soft});
 caption(s,'Условно · CAPEX 3 млн UZS · OPEX 100 тыс. UZS/мес.',7.26,3.15,5.22,{fontSize:10.4});
 table(s,['Сценарий','Случаи × доля','Месяц, UZS'],data.finance.map(r=>[r.label,r.events+' × '+Math.round(r.share*100)+'%',n0(r.gain)]),7.24,3.58,[1.76,1.65,1.89],{headH:.35,rh:.44,font:11.2,align:['left','center','right']});
 t(s,'ROI₁ = (12 × чистый эффект − CAPEX) / CAPEX × 100%',7.28,5.43,5.15,.32,{fontSize:11.5,color:C.blue});
 t(s,'Для пилота нужны частота подходящих отказов, маржа и реальные затраты.',7.30,5.89,5.10,.48,{fontSize:12.2,color:C.soft,valign:'top'});
 note(s,10);
}
{
 const s=page(main,11,'10  /  ВНЕДРЕНИЕ','Пилот на одном участке','Предложение команды · условия перехода согласуются с SAFIA');
 flow(s,['Данные','Калибровка','Теневой режим','Пилот','Масштабирование'],left,1.63,12.17,.91,2,{font:13});
 table(s,['Этап','Кто и что делает','Условие перехода'],[
  ['01  Данные','Производство и технолог · маршруты, смены, простои','Есть журнал фактической работы'],
  ['02  Калибровка','Инженер и финансист · ограничения и ставки','Модель воспроизводит типовые смены'],
  ['03  Теневой режим','Диспетчер и команда · параллельное сравнение','Планы допустимы, такт и эффект измерены'],
  ['04  Пилот','Руководитель смены · ручное подтверждение','Есть результат и проверенная процедура отката'],
  ['05  Масштабирование','Владелец производства · решение по доказательствам','Пилот прошёл согласованные критерии'],
 ],left,2.73,[2.44,5.10,4.63],{headH:.38,rh:.57,font:12.7,highlight:(_,i)=>i===0});
 box(s,left,6.31,12.17,.46,C.surface);
 t(s,'Для старта достаточно обезличенных выгрузок, технолога и владельца участка.',.72,6.40,11.86,.24,{fontSize:13.1,color:C.blue});
 note(s,11);
}
{
 const s=main.addSlide();s.background={color:C.bg};
 mark(s,.63,.54,1.45);
 m(s,'FROM FAILURE TO RESILIENCE',1.28,.66,5.5,.22,{fontSize:11,color:C.orange});
 b(s,'Стабильное производство.\nСохранённое качество.\nЗабота в каждой детали.',.61,1.50,12,2.84,{fontFace:display,fontSize:43});
 line(s,.66,4.69,.78,C.gold,.035);
 t(s,'Следующий шаг — проверка PHOENIX на реальных данных SAFIA.',.64,5.09,11.97,.76,{fontSize:25,color:C.fg});
 caption(s,'Конкурсный инженерный проект для SAFIA',.65,6.38,11.81,{fontSize:13});
 foot(s,12,12,false,'Следующее решение · выбрать участок и владельца пилота');
 note(s,12);
}

const appendix=init('PHOENIX · техническое приложение');
function ap(n,title,src) {return page(appendix,n,'ТЕХНИЧЕСКОЕ ПРИЛОЖЕНИЕ',title,src,true);}
function an(s,notes){s.addNotes(notes);}
{
 const s=ap(1,'Постановка задачи и чтение приложения','MATHEMATICAL_MODEL.md · optimization/objective.py');
 box(s,left,1.69,6.86,3.61,C.panel);
 b(s,'Flexible Job Shop с отказами',.80,1.90,6.40,.39,{fontSize:20});
 m(s,'L(x) = Σᵢ wᵢ max(0, Cᵢ − Dᵢ)',.80,2.56,6.40,.38,{fontSize:21,color:C.blue});
 m(s,'x* ∈ argmin { L(x) | x ∈ Ω }',.80,3.18,6.39,.37,{fontSize:19,color:C.orange});
 t(s,'Ω включает маршруты, окна, людей, материалы,\nвместимость и допустимую заморозку операций.',.80,4.17,6.39,.64,{fontSize:15,color:C.soft});
 panel(s,7.70,1.69,5.04,1.67,'Cᵢ, Dᵢ и wᵢ','Завершение партии, дедлайн и приоритет.');
 panel(s,7.70,3.65,5.04,1.65,'Штраф за отмену','При разрешённой отмене временная цель ставит число принятых партий первым.',C.orange);
 t(s,'Перейти к ответу',left,5.76,12.05,.34,{fontSize:15,color:C.soft});
 nav(s,[['Модель',2],['Валидатор',9],['Эксперименты',10],['Абляция',12],['Данные SAFIA',15]]);
 an(s,'Уточните, что weighted tardiness и денежная цель — разные показатели. Принятие партии моделируется явно.');
}
{
 const s=ap(2,'Flexible Job Shop в модели PHOENIX','domain/model.py · optimization/cp_sat.py');
 const bullets=[['Партия → операции','Каждая партия состоит из ориентированного графа.'],['Операция → режим','Режим задаёт совместимую машину, длительность и нагрузку.'],['Режим → интервал','Выбранный интервал резервирует координаты времени.'],['Сценарий → состояние','Отказы обновляют только наблюдаемые окна доступности.']];
 twoByTwo(s,bullets);
 an(s,'Одно назначение выбирается для каждой принятой операции. Параллельность ограничивается мощностью поста и работниками.');
}
{
 const s=ap(3,'Технологический граф и критический путь','analytics/diagnostics.py · scenario_results.json');
 flow(s,['Подготовка\n4 мин','Замешивание\n9 мин','Выпечка\n12 мин'],.62,1.85,8.1,1.24,1,{font:16});
 box(s,9.10,1.85,3.60,1.24,C.panel);m(s,'25 мин',9.28,2.06,3.0,.50,{fontSize:30,color:C.blue});
 caption(s,'Учебные длительности маршрута',.63,3.24,12);
 panel(s,.62,3.87,5.92,2.22,'Критический путь','Нижняя граница без очередей. Ресурсные ограничения могут её увеличить.');
 panel(s,6.80,3.87,5.92,2.22,'Партия J-006','Структурный дефицит 4 минуты даже для изолированного маршрута.',C.orange);
 an(s,'Для реальных данных нужен DAG допустимых переходов и длительности. Изолированный сертификат не доказывает возможность совместного графика.');
}
{
 const s=ap(4,'Бинарное назначение и интервалы времени','optimization/cp_sat.py · MATHEMATICAL_MODEL.md');
 box(s,.61,1.73,12.10,1.44,C.panel);
 m(s,'xₒₘ ∈ {0, 1}    Σₘ xₒₘ = yᵢ    Eₒ = Sₒ + pₒₘ  при  xₒₘ = 1',.85,2.13,11.65,.48,{fontSize:21,color:C.blue});
 panel(s,.62,3.57,5.96,2.62,'Когда yᵢ = 1','Для операции выбирается ровно один совместимый режим; начало и конец резервируют ресурс.');
 panel(s,6.80,3.57,5.92,2.62,'Когда yᵢ = 0','Партия отменяется только если это допустимо политикой. Учёт недопоставки сохраняется.',C.orange);
 an(s,'Обозначения показывают логику, которую можно проверить в модели CP-SAT. Предел вместимости учитывается по нагрузкам интервалов.');
}
{
 const s=ap(5,'Где действуют жёсткие ограничения','optimization/constraints.py · optimization/validator.py');
 twoByTwo(s,[
  ['Оборудование','NoOverlap для единичных ресурсов. Cumulative для общей вместимости.'],
  ['Персонал','Квалификация, доступность и отсутствие конфликтующих назначений.',C.orange],
  ['Маршрут','Предшествование, допустимое ожидание, материалы и совместимость.'],
  ['Время и переналадка','Смены, простой, очередь и правило допущенной последовательности.',C.orange],
 ]);
 an(s,'Модель не заменяет технологические нормативы. Перед пилотом владелец данных утверждает совместимость, ожидание и санитарные допуски.');
}
{
 const s=ap(6,'CP-SAT, качество решения и Hybrid','Лаборатория V0.4 · optimization/cp_sat.py');
 uiShot(appendix,s,'05-optimization-lab',.62,1.67,7.45,4.70);
 panel(s,8.29,1.68,4.37,1.43,'OPTIMAL','Оптимальность доказана в рамках модели.',C.green);
 panel(s,8.29,3.25,4.37,1.43,'FEASIBLE / UNKNOWN','Есть проверенный кандидат / кандидат не найден в бюджете.',C.orange,{titleSize:16,size:12.6});
 panel(s,8.29,4.82,4.37,1.48,'Hybrid','Часть бюджета отводится на EDD-подсказку и проверенный резерв.');
 an(s,'Решатель публикует статус, цель, нижнюю границу, gap, поиск и проверку. Лимит относится к одному вызову, не всему циклу.');
}
{
 const s=ap(7,'Скользящий горизонт и наблюдаемые события','simulation/engine.py · AUDIT_REPORT.md');
 uiShot(appendix,s,'03-production-schedule',.62,1.64,7.80,4.88);
 panel(s,8.65,1.70,4.03,1.44,'До t₀','Фактическое исполнение и незатронутая работа сохраняются.');
 panel(s,8.65,3.27,4.03,1.44,'В t₀','В обе ветви приходит отказ и одна оценка ремонта.',C.red);
 panel(s,8.65,4.84,4.03,1.49,'После t₀','Снимок обновляется, а новый проверенный план применяется по заданной политике.',C.blue,{size:12.8});
 an(s,'В идеализированном режиме пересчёт применяется мгновенно в игровом времени; операционный режим учитывает измеренную задержку.');
}
{
 const s=ap(8,'Что происходит с прерванной партией','simulation/engine.py · технологический профиль партии');
 twoByTwo(s,[
  ['Resume','Продолжить с оставшимися минутами в разрешённом режиме.'],
  ['Restart','Начать операцию с начала. Учитываются дополнительные затраты.',C.orange],
  ['Transfer','Переносить только если маршрут допускает перенос на совместимый ресурс.'],
  ['Discard','При невозможности безопасного продолжения фиксировать списание один раз.',C.red],
 ]);
 an(s,'Решение принимается заданным технологическим профилем. Совместимость станка сама по себе не создаёт разрешение на перенос.');
}
{
 const s=ap(9,'Проверка независимо от решателя','AUDIT_REPORT.md · backend/tests · DEVELOPMENT_PROGRESS.md');
 const check=[['Расписание','Ресурсы, граф, вместимость, заморозка и право отмены.'],['Скаляр цели','Целочисленная цель CP-SAT сверяется с внешним расчётом.'],['Малый оракул','Перебор назначений, допустимых стартов и экипажей.']];
 check.forEach(([title,desc],i)=>panel(s,.61,1.71+i*1.50,6.11,1.36,title,desc,i===1?C.orange:C.blue,{size:12.7}));
 box(s,7.01,1.71,5.72,4.39,C.panel);
 m(s,'40',7.28,2.02,2.17,.81,{fontSize:48,color:C.orange});
 t(s,'генеративных сравнений с перебором',7.33,2.98,4.99,.46,{fontSize:17});
 line(s,7.29,3.75,5.16);
 m(s,'31 + 3 + 3',7.27,4.08,5.12,.70,{fontSize:30,color:C.blue});
 t(s,'Backend · ядро V0.1 · Playwright',7.30,5.06,4.93,.44,{fontSize:15,color:C.soft});
 an(s,'Точное решение на малых размерностях не доказывает масштабируемость. Отдельно проверяются траектории отказов и интерфейс.');
}
{
 const s=ap(10,'Парный дизайн и неопределённость','benchmark_config.json · statistical_analysis.json');
 chartImage(appendix,s,'paired-intervals',.62,1.75,7.38,3.00);
 box(s,.62,4.91,7.38,1.87,C.panel);
 b(s,'CP-SAT против адаптивного FIFO',.81,5.02,6.98,.33,{fontSize:15});
 line(s,.84,5.61,6.91*12/30,C.green,.29);
 line(s,.84+6.91*12/30,5.61,6.91*18/30,C.red,.29);
 caption(s,'12 побед',.86,6.02,2.51,{fontSize:12,color:C.green});
 caption(s,'0 ничьих',3.46,6.02,1.16,{fontSize:10});
 caption(s,'18 поражений',5.55,6.02,2.20,{fontSize:12,color:C.red,align:'right'});
 panel(s,8.25,1.75,4.44,1.52,'30 общих входов','Три семейства × 10 seeds. Один поток и 0,35 с на решение.');
 panel(s,8.25,3.45,4.44,1.52,'Парный bootstrap','5 000 повторов по кластерам seed. Знак «+» означает пользу целевой стратегии.',C.orange,{size:12.5});
 panel(s,8.25,5.16,4.44,1.69,'CP-SAT против FIFO','12 побед · 0 ничьих · 18 поражений по расчётным потерям.');
 an(s,'Интервалы исследовательские. Kластеры нужны, потому что одинаковые сценарные seed повторяются в семействах. Интервал Hybrid против CP-SAT включает ноль.');
}
{
 const s=ap(11,'Полная таблица адаптивных стратегий','aggregated_results.csv · средние по 30 входам · синтетика');
 const rows=data.ids.map(i=>{const r=data.means[i];return [data.labels[i],n1(r.weighted_tardiness),pct(r.on_time_rate),n1(r.economic_loss),n1(r.rescheduling_latency_ms),pct(r.solver_feasibility_rate)];});
 table(s,['Алгоритм','Взвеш. опоздание','Вовремя','Потери, UZS','Пересчёт*, мс','Допустимость'],rows,.61,1.71,[2.14,2.16,1.52,2.12,2.03,2.16],{rh:.48,headH:.43,font:13,align:['left','right','right','right','right','right'],highlight:(k,i)=>data.ids[k]==='cp_sat'&&i===0});
 caption(s,'* Среднее по прогонам от максимального времени пересчёта каждого прогона.',.70,6.18,12.00);
 caption(s,'Прогноз оптимизируется по опозданию. Модельные денежные потери измеряются отдельно.',.70,6.59,12.00);
 an(s,'Повторно проверьте, что порядок строк отсортирован по деньгам. FIFO лидирует по потерям, Greedy — по доле партий вовремя.');
}
{
 const s=ap(12,'Что меняется при абляции','ablation_results.csv · по 3 наблюдения на вариант');
 chartImage(appendix,s,'ablation',.62,1.66,8.15,4.69);
 panel(s,9.01,1.68,3.70,1.42,'A/B · Диспетчеризация','Имитируем статический и адаптивный EDD.',C.blue,{titleSize:15,size:12.7});
 panel(s,9.01,3.24,3.70,1.42,'C/D/E · Ресурсы','Ручной пост и отдельное послабление труда.',C.orange,{titleSize:15,size:12.7});
 panel(s,9.01,4.80,3.70,1.48,'F/G · Цель','Одинаковая нормировка, разные веса стабильности.',C.blue,{titleSize:15,size:12.7});
 caption(s,'* Снятие ограничений труда — аналитический вариант. Он меняет набор допустимых действий.',.69,6.55,11.99);
 an(s,'Не делайте причинных выводов из трёх наблюдений. Покажите, какие именно допущения меняются в каждом сравнении.');
}
{
 const s=ap(13,'Время поиска на больших входах','scaling_results.csv · standard · бюджет одного решения 0,35 с');
 chartImage(appendix,s,'performance-scaling',.62,1.72,8.10,4.62);
 panel(s,8.97,1.73,3.73,1.46,'3–500 партий','Изолированные процессы и фиксированный режим расчёта.');
 panel(s,8.97,3.34,3.73,1.46,'На 500 партиях','CP-SAT вернул UNKNOWN. EDD и Hybrid построили частичные планы.',C.red,{size:12.7});
 panel(s,8.97,4.95,3.73,1.44,'Число альтернатив','Переналадки добавляют квадратичное число пар кандидатов.',C.orange,{size:12.5});
 caption(s,'Обе оси логарифмические. Время цикла включает построение, поиск и валидацию.',.70,6.57,12);
 an(s,'Не сравнивайте время без качества ответа. Уточняйте лимит, статус и долю выпуска на одинаковом размере.');
}
{
 const s=ap(14,'Экономика и анализ чувствительности','scenario_results.json · repair_sensitivity.csv · условные инвестиции');
 b(s,'Что влияет на чистый эффект',.64,1.62,5.88,.35,{fontSize:15});
 b(s,'Ремонт · факт синтетических прогонов',6.83,1.62,5.87,.35,{fontSize:15});
 chartImage(appendix,s,'financial-sensitivity',.62,2.02,5.87,3.21);
 chartImage(appendix,s,'repair-sensitivity',6.82,2.02,5.87,3.21);
 t(s,'Чистый эффект = предотвращённая потеря × случаи × доля − OPEX',.69,5.43,11.95,.32,{fontSize:14.3});
 t(s,'ROI первого года = (12 × чистый эффект − CAPEX) / CAPEX × 100%',.69,5.85,11.95,.32,{fontSize:14.3,color:C.blue});
 caption(s,'Базовый расчёт · 8 случаев × 70% · 32 938 UZS/мес. · окупаемость 91,1 мес. на условном CAPEX 3 млн.',.69,6.45,11.95);
 an(s,'Условия справа меняют фактический ремонт в синтетических прогонах. Слева сценарии задают параметры переноса эффекта, а не бизнес-прогноз.');
}
{
 const s=ap(15,'Что нужно подтвердить до промышленного запуска','LIMITATIONS.md · SAFIA_DATA_REQUIREMENTS.md');
 twoByTwo(s,[
  ['Производственный журнал','Маршруты, фактические времена операций и смены.'],
  ['Отказы и изменения оценки','Момент сообщения, оценка, уточнения и факт восстановления.',C.red],
  ['Экономический эталон','Маржа, переменные затраты, цена задержки и действующий способ реагирования.'],
  ['Операционный допуск','Подтверждение технолога, ответственный диспетчер и тест отката.',C.orange],
 ]);
 an(s,'Откройте требования к данным. Строгие технические ограничения проверяются после калибровки модели под один участок.');
}

const summary=init('PHOENIX · краткая записка для руководства SAFIA');
{
 const s=summary.addSlide();s.background={color:C.bg};
 mark(s,.64,.54,1.35);m(s,'SAFIA / PHOENIX V0.4',1.23,.58,8.9,.28,{fontSize:11,color:C.orange});
 b(s,'Пилот по устойчивости производства',.62,1.06,12.11,.66,{fontSize:35});
 t(s,'Цель — измерить, когда перепланирование после отказа сокращает потери.',.63,1.92,12.09,.47,{fontSize:17,color:C.soft});
 panel(s,.63,2.68,5.90,1.70,'Что уже подтверждено','В одиночном сценарии CP-SAT снизил оценку потерь с 66 844 до 43 105 UZS при равном выпуске 253 изделия.',C.blue,{size:14});
 panel(s,6.84,2.68,5.89,1.70,'Где преимущество ограничено','В 420 синтетических прогонах FIFO дешевле в среднем. Модель упирается в мощность и доступность персонала.',C.orange,{size:14});
 panel(s,.63,4.61,5.90,1.65,'Что измеряем в тени','Допустимость, срок, фактический выпуск, такт решения и экономику относительно процесса SAFIA.',C.blue,{size:14});
 panel(s,6.84,4.61,5.89,1.65,'Что нужно от SAFIA','Один участок, обезличенная история, технолог и ответственный диспетчер.',C.orange,{size:14});
 foot(s,1,1,false,'Окупаемость и промышленный эффект требуют проверки');
}

Promise.all([
 main.writeFile({fileName:path.join(root,'PHOENIX_MAIN.pptx')}),
 appendix.writeFile({fileName:path.join(root,'PHOENIX_TECHNICAL_APPENDIX.pptx')}),
 ...(process.env.PHOENIX_SUMMARY_PPTX ? [summary.writeFile({fileName:process.env.PHOENIX_SUMMARY_PPTX})] : []),
]).catch(error=>{console.error(error);process.exitCode=1;});
