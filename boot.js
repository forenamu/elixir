NativeLedger.ready.then(() => {
  const script = document.createElement('script'); script.src = './app.js'; document.body.append(script);
}).catch(() => {
  const error = document.createElement('p');
  error.className = 'startup-error';
  error.textContent = '보안 저장소를 열지 못했어요. 기존 데이터 보호를 위해 초기화를 멈췄어요. 앱을 다시 실행해 주세요.';
  document.querySelector('main').replaceChildren(error);
});
