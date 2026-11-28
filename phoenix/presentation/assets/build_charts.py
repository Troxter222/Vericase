from pathlib import Path
import json, csv, statistics, shutil
from matplotlib.colors import LinearSegmentedColormap
import numpy as np
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.ticker import FuncFormatter

out=Path(__file__).resolve().parents[1]
p=out.parent/"results"
def read(name):
 with (p/name).open(newline='') as f: return list(csv.DictReader(f))
def load(name):return json.loads((p/name).read_text())
raw=read('raw_results.csv')
agg=read('aggregated_results.csv')
paired=load('statistical_analysis.json')['comparisons']
scale=read('scaling_results.csv')
ablation=read('ablation_results.csv')
repair=read('repair_sensitivity.csv')
demo=load('scenario_results.json')['original_demo']
ids=['fifo','edd','hybrid','cp_sat','greedy','critical_ratio','spt','wspt']
labels={'fifo':'FIFO','edd':'EDD','hybrid':'Hybrid','cp_sat':'CP-SAT','greedy':'Greedy','critical_ratio':'Critical Ratio','spt':'SPT','wspt':'WSPT'}
tokens=json.loads((out.parent/'branding'/'DESIGN_TOKENS.json').read_text())['color']['light']
orange=tokens['chart-phoenix']; blue=tokens['chart-alternate']; green=tokens['success']; red=tokens['danger']
grey=tokens['chart-baseline']; dark=tokens['surface-elevated']; light=tokens['text-primary']; border=tokens['border']
warm=LinearSegmentedColormap.from_list('warm', [tokens['surface'],tokens['accent'],tokens['heading']])
colors={i:(orange if i=='cp_sat' else blue if i=='hybrid' else grey) for i in ids}
plt.rcParams.update({'font.family':'DejaVu Sans','font.size':13,'figure.facecolor':dark,'axes.facecolor':dark,'axes.labelcolor':grey,'xtick.color':grey,'ytick.color':light,'text.color':light,'axes.edgecolor':border,'savefig.facecolor':dark})
number=FuncFormatter(lambda x,_:f'{x:,.0f}'.replace(',',' '))
def canvas(xlabel=None, ylabel=None, figsize=(9.6,4.8)):
 fig,ax=plt.subplots(figsize=figsize,layout='constrained')
 for key in ('top','right','left'):ax.spines[key].set_visible(False)
 ax.tick_params(length=0)
 ax.grid(axis='y',color=border,alpha=.75)
 ax.set_axisbelow(True)
 if xlabel:ax.set_xlabel(xlabel)
 if ylabel:ax.set_ylabel(ylabel)
 return fig,ax
def save(fig,name):fig.savefig(out/'charts'/f'{name}.png',dpi=190);plt.close(fig)
mean={(r['algorithm'],r['metric']):float(r['mean']) for r in agg if r['adaptive']=='True' and r['mean']}
adapt=[r for r in raw if r['adaptive']=='True' and r['successful_validated_policy']=='True']
f,a=canvas('Средние потери за прогон, UZS')
a.barh([labels[i] for i in ids[::-1]],[mean[i,'economic_loss'] for i in ids[::-1]],color=[colors[i] for i in ids[::-1]],height=.64)
a.set_xlim(0,26000); a.xaxis.set_major_formatter(number);save(f,'algorithm-comparison')
f,a=canvas(ylabel='Экономические потери, UZS')
bp=a.boxplot([[float(r['economic_loss']) for r in adapt if r['algorithm']==identifier] for identifier in ids],tick_labels=[labels[i] for i in ids],patch_artist=True,
medianprops={'color':dark,'linewidth':2},whiskerprops={'color':grey},capprops={'color':grey},flierprops={'markeredgecolor':grey,'markersize':4})
for patch,i in zip(bp['boxes'],ids):patch.set_facecolor(colors[i]);patch.set_edgecolor(colors[i])
a.set_ylim(bottom=0);a.yaxis.set_major_formatter(number);a.tick_params(axis='x',labelrotation=18);save(f,'loss-distribution')
paired_fifo=next(r for r in paired if r['metric']=='economic_loss' and r['algorithm']=='fifo' and r['target']=='cp_sat' and r['adaptive'])
paired_hybrid=next(r for r in paired if r['metric']=='economic_loss' and r['algorithm']=='cp_sat' and r['target']=='hybrid' and r['adaptive'])
selected=[paired_fifo,next(r for r in paired if r['metric']=='economic_loss' and r['algorithm']=='edd' and r['target']=='cp_sat' and r['adaptive']),paired_hybrid]
f,a=canvas('Средняя парная разница в потерях, UZS',figsize=(8.6,2.6))
a.axvline(0,color=grey,linestyle='--',linewidth=1)
names=['CP-SAT vs FIFO','CP-SAT vs EDD','Hybrid vs CP-SAT']
for y,r in enumerate(selected):
 d=r['delta'];a.errorbar(d['mean'],y,xerr=[[d['mean']-d['ci95'][0]],[d['ci95'][1]-d['mean']]],fmt='o',color=blue if y==2 else orange,linewidth=2,capsize=4)
a.set_yticks(range(3),names);a.invert_yaxis();a.xaxis.set_major_formatter(number);save(f,'paired-intervals')
f,a=canvas(ylabel='Число пар')
subset=[r for r in paired if r['target']=='cp_sat' and r['adaptive'] and r['metric']=='economic_loss']
base=np.zeros(len(subset))
for key,title,color in [('win','Победа CP-SAT',green),('tie','Ничья',grey),('loss','Поражение CP-SAT',red)]:
 values=[r[key] for r in subset]
 a.bar([labels[r['algorithm']] for r in subset],values,bottom=base,color=color,label=title);base+=values
a.set_ylim(0,32);a.legend(frameon=False,loc='upper center',ncols=3,bbox_to_anchor=(.5,1.16),labelcolor=light);save(f,'win-tie-loss')
f,a=canvas('Партии','Цикл обработки, мс')
for i in ('edd','cp_sat','hybrid'):
 rows=[r for r in scale if r['variant']=='standard' and r['algorithm']==i and r['request_ms']]
 a.plot([int(r['scenario_size']) for r in rows],[float(r['request_ms']) for r in rows],'-o',color=colors[i],label=labels[i],linewidth=2)
a.set_xscale('log');a.set_yscale('log');a.set_xticks([3,5,10,20,50,100,200,500],['3','5','10','20','50','100','200','500'])
a.yaxis.set_major_formatter(number);a.legend(frameon=False,labelcolor=light,loc='upper left');save(f,'performance-scaling')
f,a=canvas('Фактическая длительность ремонта, мин','Средние потери, UZS')
for i in ('edd','cp_sat'):
 x=sorted({int(r['repair_minutes']) for r in repair})
 y=[statistics.mean(float(r['economic_loss']) for r in repair if r['algorithm']==i and int(r['repair_minutes'])==d and r['successful_validated_policy']=='True') for d in x]
 a.plot(x,y,'-o',color=colors[i],label=labels[i],linewidth=2)
a.set_ylim(bottom=0);a.yaxis.set_major_formatter(number);a.legend(frameon=False,labelcolor=light);save(f,'repair-sensitivity')
f,a=canvas('Средние потери, тыс. UZS',figsize=(8.9,4.4))
variants=list(dict.fromkeys(r['variant'] for r in ablation))
texts=['A  EDD, статический','B  EDD, адаптивный','C  CP-SAT без ручного поста','D  CP-SAT с ручным постом','E  Ослабление труда*','F  Вес стабильности 0','G  Вес стабильности 2']
a.barh(texts[::-1],[statistics.mean(float(r['economic_loss']) for r in ablation if r['variant']==variant and r['successful_validated_policy']=='True')/1000 for variant in variants[::-1]],color=[grey if z==4 else blue for z in range(7)][::-1])
a.set_xlim(left=0);save(f,'ablation')
f,a=canvas(figsize=(6.4,4.05))
families=['normal','mixer','simultaneous']
v=np.array([[statistics.mean(float(r['economic_loss']) for r in adapt if r['scenario']==j and r['algorithm']==i)/1000 for j in families] for i in ['fifo','edd','greedy','cp_sat','hybrid']])
im=a.imshow(v,cmap=warm,aspect='auto',vmin=0,vmax=float(v.max())+3)
a.grid(False);a.set_xticks(range(3),['Штатный','Тестомес','Двойной отказ'])
a.set_yticks(range(5),[labels[i] for i in ['fifo','edd','greedy','cp_sat','hybrid']])
for iy in range(5):
 for ix in range(3): a.text(ix,iy,str(round(v[iy,ix],1)).replace('.',','),ha='center',va='center',fontweight='bold',color=light if v[iy,ix]<(v.max()+3)*.63 else dark)
save(f,'heatmap')
base=demo['results']['edd']['actual'];phoenix=demo['results']['cp_sat']['actual'];delta=base['economic_loss']-phoenix['economic_loss']
capex=3000000;opex=100000
finance=[]
for label,n,r in [('Осторожный',4,.4),('Базовый',8,.7),('Оптимистичный',12,.9)]:
 gain=delta*n*r-opex
 finance.append({'label':label,'events':n,'share':r,'gain':gain,'payback':capex/gain if gain>0 else None,'roi':(gain*12-capex)/capex})
f,a=canvas('Случаев в месяц','Чистый эффект, UZS/мес.',figsize=(8.4,4.6))
for ratio,color in [(.4,grey),(.7,blue),(.9,orange)]:
 x=np.arange(0,14);a.plot(x,delta*x*ratio-opex,color=color,label=f'{int(ratio*100)}% реализуемого эффекта',linewidth=2)
a.axhline(0,color=grey,linestyle='--',linewidth=1);a.yaxis.set_major_formatter(number);a.legend(frameon=False,labelcolor=light);save(f,'financial-sensitivity')
result={'ids':ids,'labels':labels,'means':{i:{m:mean[i,m] for m in ['weighted_tardiness','economic_loss','on_time_rate','rescheduling_latency_ms','solver_feasibility_rate']} for i in ids},
'base':{k:base[k] for k in ['economic_loss','completed_quantity','weighted_tardiness','on_time_rate','cost','late_fees']},
'phoenix':{k:phoenix[k] for k in ['economic_loss','completed_quantity','weighted_tardiness','on_time_rate','cost','late_fees']},
'finance':finance,'capex':capex,'opex':opex,'pair_fifo':paired_fifo,'pair_hybrid':paired_hybrid,
'scaling':[r for r in scale if r['variant']=='standard' and r['algorithm']=='cp_sat']}
(out/'charts'/'slide_data.json').write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n')
shutil.copyfile(out.parent/'branding'/'phoenix-icon.svg',out/'assets'/'phoenix-mark.svg')
