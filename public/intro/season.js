// 12월이면 <html class="xmas"> — xmas.css(크리스마스 색·장식)가 켜진다. 1월 1일에 저절로 꺼짐. head에서 바로 실행(깜빡임 없게)
if (new Date().getMonth() === 11) document.documentElement.classList.add("xmas");
