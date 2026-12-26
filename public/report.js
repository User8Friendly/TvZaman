// The report form: a visitor says what is wrong with the clip on screen, and it reaches the owner by email.
// Where reports go (worker/report.js, saved in a Cloudflare D1 database). Empty: the button is hidden.
export const REPORT_URL = 'https://zamantv-report.serraj-mohamed.workers.dev';

const REASONS = [
  ['broken', 'الفيديو لا يعمل'],
  ['wrong', 'البلد أو العقد أو الفئة غير صحيحة'],
  ['modern', 'فيديو حديث وليس من تلفزيون زمان'],
  ['offensive', 'محتوى غير لائق'],
  ['rights', 'أملك حقوق هذا المقطع وأطلب إزالته'],
  ['other', 'سبب آخر'],
];

let dialog, clip;
function build(url, say) {
  dialog = document.createElement('dialog');
  dialog.id = 'report';
  dialog.className = 'report';
  dialog.innerHTML = `<form>
    <h2>أبلغ عن هذا المقطع</h2>
    <p class="clip"></p>
    <fieldset><legend>ما المشكلة؟</legend>${REASONS.map(([id, text]) => `<label><input type="radio" name="reason" value="${id}" required> ${text}</label>`).join('')}</fieldset>
    <label class="field">تفاصيل (اختياري)<textarea name="note" rows="3" maxlength="1000"></textarea></label>
    <label class="field">بريدك إن أردت ردًّا (اختياري)<input type="email" name="email" maxlength="200" dir="ltr" autocomplete="email"></label>
    <input class="trap" name="website" tabindex="-1" autocomplete="off" aria-hidden="true">
    <p class="problem" role="alert" hidden>لم يُرسل البلاغ. تحقّق من الإنترنت وحاول من جديد.</p>
    <div class="buttons"><button type="submit" class="send">إرسال</button><button type="button" class="cancel">إلغاء</button></div>
  </form>`;
  document.body.append(dialog);
  const form = dialog.querySelector('form');
  const send = dialog.querySelector('.send');
  const problem = dialog.querySelector('.problem');
  dialog.querySelector('.cancel').onclick = () => dialog.close();
  dialog.onclick = e => { if (e.target === dialog) dialog.close(); }; // outside the form
  form.onsubmit = async e => {
    e.preventDefault();
    send.disabled = true;
    problem.hidden = true;
    const ok = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...clip, ...Object.fromEntries(new FormData(form)) }),
      signal: AbortSignal.timeout(15000),
    }).then(r => r.ok, () => false);
    send.disabled = false;
    if (!ok) { problem.hidden = false; return; } // what they wrote stays
    form.reset();
    dialog.close();
    say('شكرًا، وصل بلاغك');
  };
}

// `about` is the clip as it was when the button was pressed: the TV moves on while the form is open.
export function openReport(about, say, url = REPORT_URL) {
  if (!dialog) build(url, say);
  clip = about;
  dialog.querySelector('.clip').textContent = about.title;
  dialog.querySelector('.problem').hidden = true;
  dialog.showModal();
}
