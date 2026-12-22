/**
 * What the clipboard holds after copying from the places people write in, and
 * what a rich part of a page takes of each. Used by test/paste-rich.test.js
 * in node and by scripts/ui-check.mjs ("pasting") in real browsers.
 * `html` and `text` are the clipboard's two forms; `gives` is the inside of an
 * empty rich part after the paste, on a site with h2 and h3 headings.
 */
export const WORD = {
  text: 'Summer classes\r\nAll classes are free. Read the rules first.\r\n·\tBring gloves\r\n·\tBring water\r\no\tTwo bottles\r\n1.\tSign in\r\n2.\tFind a bed\r\nAdult\t$5\r\nChild\t$2\r\nSee you there',
  html: `<html xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40">
<head><meta http-equiv=Content-Type content="text/html; charset=utf-8"><meta name=Generator content="Microsoft Word 15">
<!--[if gte mso 9]><xml><w:WordDocument><w:View>Normal</w:View></w:WordDocument></xml><![endif]-->
<style><!-- /* Style Definitions */ p.MsoNormal, li.MsoNormal {margin:0in; font-size:12.0pt; font-family:"Calibri",sans-serif;} --></style></head>
<body lang=EN-US style='tab-interval:.5in'><!--StartFragment-->
<h1 style='margin-top:12.0pt'><span style='font-family:"Times New Roman",serif;color:red'>Summer classes<o:p></o:p></span></h1>
<p class=MsoNormal><o:p>&nbsp;</o:p></p>
<p class=MsoNormal style='line-height:150%'><span style='font-size:11.0pt;font-family:"Calibri",sans-serif;color:#1F3864'>All classes are <b style='mso-bidi-font-weight:normal'>free</b>. Read <i>the</i> <a href="https://example.org/rules"><span style='color:#0563C1'>rules</span></a>
first.<o:p></o:p></span></p>
<p class=MsoListParagraphCxSpFirst style='margin-left:.5in;text-indent:-.25in;mso-list:l0 level1 lfo1'><![if !supportLists]><span style='font-family:Symbol;mso-fareast-font-family:Symbol'><span style='mso-list:Ignore'>·<span style='font:7.0pt "Times New Roman"'>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp; </span></span></span><![endif]>Bring <span class=SpellE>gloves</span><o:p></o:p></p>
<p class=MsoListParagraphCxSpMiddle style='margin-left:.5in;text-indent:-.25in;mso-list:l0 level1 lfo1'><![if !supportLists]><span style='font-family:Symbol'><span style='mso-list:Ignore'>·<span style='font:7.0pt "Times New Roman"'>&nbsp;&nbsp; </span></span></span><![endif]>Bring water</p>
<p class=MsoListParagraphCxSpLast style='margin-left:1.0in;text-indent:-.25in;mso-list:l0 level2 lfo1'><![if !supportLists]><span style='font-family:"Courier New"'><span style='mso-list:Ignore'>o<span style='font:7.0pt "Times New Roman"'>&nbsp;&nbsp; </span></span></span><![endif]>Two bottles</p>
<p class=MsoListParagraphCxSpFirst style='margin-left:.5in;text-indent:-.25in;mso-list:l1 level1 lfo2'><![if !supportLists]><span style='mso-list:Ignore'>1.<span style='font:7.0pt "Times New Roman"'>&nbsp;&nbsp; </span></span><![endif]>Sign in</p>
<p class=MsoListParagraphCxSpLast style='margin-left:.5in;text-indent:-.25in;mso-list:l1 level1 lfo2'><![if !supportLists]><span style='mso-list:Ignore'>2.<span style='font:7.0pt "Times New Roman"'>&nbsp;&nbsp; </span></span><![endif]>Find a bed</p>
<table class=MsoTableGrid border=1 cellspacing=0 style='border-collapse:collapse;border:none'><tr style='mso-yfti-irow:0'><td width=312 style='width:233.75pt;border:solid windowtext 1.0pt'><p class=MsoNormal>Adult<o:p></o:p></p></td><td width=312><p class=MsoNormal>$5<o:p></o:p></p></td></tr><tr><td><p class=MsoNormal>Child</p></td><td><p class=MsoNormal>$2</p></td></tr></table>
<p class=MsoNormal><b><u><span style='color:#C00000;background:yellow'>See you there</span></u></b><img width=100 height=80 src="file:///C:/Users/x/AppData/Local/Temp/clip_image002.jpg"></p>
<!--EndFragment--></body></html>`,
  gives: '<h2>Summer classes</h2><p>All classes are <b>free</b>. Read <i>the</i> <a href="https://example.org/rules">rules</a> first.</p><ul><li>Bring gloves</li><li>Bring water<ul><li>Two bottles</li></ul></li></ul><ol><li>Sign in</li><li>Find a bed</li></ol><p>Adult $5</p><p>Child $2</p><p><b><u>See you there</u></b></p>',
};

/** Safari hands Word's text over with Word's own styles taken out. */
export const WORD_SAFARI = {
  text: 'Bring gloves',
  html: `<p class="MsoNormal" style="margin: 0in; font-size: 12pt; font-family: Calibri, sans-serif;">What to bring:</p><p class="MsoListParagraphCxSpFirst" style="margin: 0in 0in 0in 0.5in; text-indent: -0.25in;"><span style="font-family: Symbol;">·<span style="font-size: 7pt; font-family: &quot;Times New Roman&quot;;">&nbsp;&nbsp;&nbsp; </span></span>Bring gloves</p><p class="MsoListParagraphCxSpLast" style="margin: 0in 0in 0in 0.5in;"><span style="font-family: Symbol;">·<span style="font-size: 7pt;">&nbsp;&nbsp; </span></span>Bring water</p>`,
  gives: '<p>What to bring:</p><ul><li>Bring gloves</li><li>Bring water</li></ul>',
};

export const DOCS = {
  text: 'Our garden\nA quiet place with room for everyone.\nMonday\nMorning\nTuesday\nBeds\t12',
  html: `<meta charset='utf-8'><meta charset="utf-8"><b style="font-weight:normal;" id="docs-internal-guid-7f1c2a1e-7fff-1c2b-aaaa-0123456789ab"><h1 dir="ltr" style="line-height:1.38;margin-top:20pt;margin-bottom:6pt;"><span style="font-size:20pt;font-family:Arial,sans-serif;color:#cc0000;background-color:transparent;font-weight:400;font-style:normal;font-variant:normal;text-decoration:none;vertical-align:baseline;white-space:pre-wrap;">Our garden</span></h1><br /><p dir="ltr" style="line-height:1.38;margin-top:0pt;margin-bottom:0pt;"><span style="font-size:11pt;font-family:Arial,sans-serif;color:#000000;font-weight:400;">A </span><span style="font-size:11pt;font-family:Arial,sans-serif;color:#000000;font-weight:700;font-style:normal;">quiet</span><span style="font-size:11pt;color:#000000;font-weight:400;"> place with </span><a href="https://example.org/room" style="text-decoration:none;"><span style="font-size:11pt;color:#1155cc;text-decoration:underline;">room</span></a><span style="font-size:11pt;font-style:italic;"> for everyone</span><span>.</span></p><p dir="ltr" style="line-height:1.38;"><span> </span></p><ul style="margin-top:0;margin-bottom:0;padding-inline-start:48px;"><li dir="ltr" style="list-style-type:disc;font-size:11pt;font-family:Arial,sans-serif;" aria-level="1"><p dir="ltr" style="line-height:1.38;" role="presentation"><span style="font-size:11pt;font-weight:400;">Monday</span></p></li><ul style="margin-top:0;"><li dir="ltr" style="list-style-type:circle;" aria-level="2"><p dir="ltr" role="presentation"><span>Morning</span></p></li></ul><li dir="ltr" aria-level="1"><p dir="ltr" role="presentation"><span>Tuesday</span></p></li></ul><br /><div dir="ltr" style="margin-left:0pt;" align="left"><table style="border:none;border-collapse:collapse;"><colgroup><col width="312" /><col width="312" /></colgroup><tbody><tr style="height:0pt"><td style="border:solid #000 1pt;"><p dir="ltr"><span>Beds</span></p></td><td><p dir="ltr"><span>12</span></p></td></tr></tbody></table></div></b><br class="Apple-interchange-newline">`,
  gives: '<h2>Our garden</h2><p>A <strong>quiet</strong> place with <a href="https://example.org/room">room</a> <em>for everyone</em>.</p><ul><li>Monday<ul><li>Morning</li></ul></li><li>Tuesday</li></ul><p>Beds 12</p>',
};

/** Pages and Notes give formatted text, which the browser turns into a page of this shape. */
export const PAGES = {
  text: 'Opening day\n\nCome early.\n\t•\tCake\n\t•\tTea',
  html: `<!DOCTYPE html PUBLIC "-//W3C//DTD HTML 4.01//EN" "http://www.w3.org/TR/html4/strict.dtd"><html><head><meta http-equiv="Content-Type" content="text/html; charset=utf-8"><meta name="Generator" content="Cocoa HTML Writer"><style type="text/css">p.p1 {margin: 0.0px 0.0px 0.0px 0.0px; font: 24.0px 'Helvetica Neue'; color: #d82a1f} li.li3 {font: 11.0px 'Helvetica Neue'} span.s1 {font-kerning: none}</style></head><body>
<p class="p1"><span class="s1"><b>Opening day</b></span></p>
<p class="p2"><span class="s1"></span><br></p>
<p class="p3"><span class="s1">Come <i>early</i>.</span></p>
<ul class="ul1">
<li class="li3"><span class="s2"></span><span class="s1">Cake</span></li>
<li class="li3"><span class="s2"></span><span class="s1">Tea</span></li>
</ul>
</body></html>`,
  gives: '<p><b>Opening day</b></p><p>Come <i>early</i>.</p><ul><li>Cake</li><li>Tea</li></ul>',
};

export const WEB = {
  text: 'Water a tree\nEarly is best at 20 m² a day.\nCity guide',
  html: `<meta charset='utf-8'><div class="post" style="box-sizing: border-box; color: rgb(51, 51, 51); font-family: Lato, sans-serif; font-size: 18px;"><h4 class="t" style="box-sizing: border-box; font-family: Oswald; font-size: 40px; color: rgb(200, 0, 0);">Water a tree</h4><script>steal()</script><div style="margin: 0px 0px 20px;"><span style="font-weight: 700; color: rgb(51, 51, 51);">Early</span> is <em class="x" onclick="evil()">best</em> at 20 m<sup>2</sup> a day.</div><p style="margin: 0px;"><a class="btn" href="https://example.org/guide?a=1&amp;b=2" target="_blank" style="color: white; background: blue;">City guide</a> <a href="javascript:evil()">now</a></p><figure><img src="https://example.org/tree.jpg" class="wp-image-7" srcset="x 2x" alt="A tree" width="1600" onerror="evil()"><figcaption>An oak</figcaption></figure><blockquote class="wp-block-quote"><p>Plant it.</p></blockquote><iframe src="https://example.org"></iframe></div>`,
  gives: '<h3>Water a tree</h3><p><strong>Early</strong> is <em>best</em> at 20 m<sup>2</sup> a day.</p><p><a href="https://example.org/guide?a=1&amp;b=2">City guide</a> now</p><p><img src="https://example.org/tree.jpg" alt="A tree" style="max-width:100%"></p><p>An oak</p><blockquote>Plant it.</blockquote>',
};

/** A few words copied out of the middle of a page: they go where the cursor is, with no line of their own. */
export const FEW_WORDS = {
  text: 'a few red words',
  html: `<meta charset='utf-8'><span style="color: rgb(200, 0, 0); font-family: Georgia; font-size: 22px; font-weight: 400;">a few <b style="font-weight: 700;">red</b> words</span>`,
  gives: 'a few <b>red</b> words',
};
