from html import escape
from pathlib import Path
from reportlab.lib import colors
from reportlab.lib.enums import TA_CENTER
from reportlab.lib.pagesizes import letter
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib.units import inch
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, PageBreak, ListFlowable, ListItem

source=Path('docs/user-manual.md').read_text(encoding='utf-8')
out=Path('docs/user-manual.pdf')
styles=getSampleStyleSheet();styles.add(ParagraphStyle(name='TitleCenter',parent=styles['Title'],alignment=TA_CENTER,textColor=colors.HexColor('#0d3261'),spaceAfter=18));styles.add(ParagraphStyle(name='H2Blue',parent=styles['Heading2'],textColor=colors.HexColor('#0d3261'),spaceBefore=14,spaceAfter=6));styles.add(ParagraphStyle(name='BodyComfort',parent=styles['BodyText'],leading=15,spaceAfter=7));
def inline(text):
    text=escape(text).replace('**','')
    for left,right in [('&lt;','&lt;'),('`','')]: text=text.replace(left,right)
    return text
story=[];bullets=[]
for line in source.splitlines():
    line=line.strip()
    if not line:
        if bullets: story.append(ListFlowable(bullets,bulletType='bullet',leftIndent=18,spaceAfter=7));bullets=[]
        continue
    if line.startswith('# '): story.append(Paragraph(inline(line[2:]),styles['TitleCenter']))
    elif line.startswith('## '): story.append(Paragraph(inline(line[3:]),styles['H2Blue']))
    elif line.startswith('- '): bullets.append(ListItem(Paragraph(inline(line[2:]),styles['BodyComfort']),leftIndent=12))
    else: story.append(Paragraph(inline(line),styles['BodyComfort']))
if bullets: story.append(ListFlowable(bullets,bulletType='bullet',leftIndent=18))
def footer(canvas,doc):
    canvas.saveState();canvas.setFont('Helvetica',8);canvas.setFillColor(colors.HexColor('#63738a'));canvas.drawString(.65*inch,.42*inch,'Infoflex User Manual · Verify release status before production use');canvas.drawRightString(7.85*inch,.42*inch,str(doc.page));canvas.restoreState()
doc=SimpleDocTemplate(str(out),pagesize=letter,rightMargin=.7*inch,leftMargin=.7*inch,topMargin=.65*inch,bottomMargin=.72*inch,title='Infoflex User Manual',author='Infoflex');doc.build(story,onFirstPage=footer,onLaterPages=footer);print(out)
