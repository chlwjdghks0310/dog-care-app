// 12월이면 <html class="xmas"> — xmas.css(크리스마스 색·장식)가 켜진다. 1월 1일에 저절로 꺼짐. head에서 바로 실행(깜빡임 없게)
if (new Date().getMonth() === 11) document.documentElement.classList.add("xmas");
// 날짜로 바뀌는 문구(12/16): data-until="2027-01-01"은 그 전까지만, data-from="2027-01-01"은 그날부터 (home.css)
if (new Date().toLocaleDateString("sv-SE") >= "2027-01-01") document.documentElement.classList.add("d20270101");
