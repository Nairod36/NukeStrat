import { memo } from 'react';

// Décor panoramique du menu. Les silhouettes sont partagées entre les plans.
function Forest({ x, y, slope, count, height }: { x: number; y: number; slope: number; count: number; height: number }) {
  return Array.from({ length: count }, (_, i) => {
    const size = height * (0.25 + Math.sin(i * 73) ** 2 * 0.8);
    return <use key={i} href="#pine" transform={`translate(${x + i * 5},${y + slope * i * 5}) scale(${size / 50})`} />;
  });
}

export const Horizon = memo(function Horizon() {
  return <svg className="horizon" viewBox="0 0 1240 320" preserveAspectRatio="xMaxYMid slice" aria-hidden="true">
    <defs>
      <linearGradient id="sky" x2="0" y2="1">
        <stop stopColor="#244e61"/><stop offset=".28" stopColor="#7a9390"/><stop offset=".56" stopColor="#ffb26e"/>
        <stop offset=".7" stopColor="#ffd483"/><stop offset=".701" stopColor="#568385"/><stop offset="1" stopColor="#153b50"/>
      </linearGradient>
      <radialGradient id="sunlight">
        <stop stopColor="#ffcf68"/><stop offset=".38" stopColor="#ff9e45" stopOpacity=".8"/><stop offset="1" stopColor="#fe8340" stopOpacity="0"/>
      </radialGradient>
      <linearGradient id="shade">
        <stop stopColor="#07141e"/><stop offset=".25" stopColor="#0a1924" stopOpacity=".96"/>
        <stop offset=".46" stopColor="#0b202d" stopOpacity=".77"/><stop offset=".68" stopColor="#102837" stopOpacity="0"/>
      </linearGradient>
      <pattern id="mesh" width="38" height="38" patternUnits="userSpaceOnUse">
        <path d="M0 38V0H38" fill="none" stroke="#bbe8e3" strokeOpacity=".12"/>
      </pattern>
      <path id="pine" d="M0-50-6-30-3-32-9-20-5-21-12-9-7-11-15-2-1-4V2H1V-4L13-1 7-10 11-9 5-21 9-18 3-32 6-30Z"/>
      <path id="bird" d="M-11-3Q-4-4 0 0Q3-5 11-5Q3-3 0 3Z"/>
    </defs>
    <path fill="url(#sky)" d="M0 0h1240v320H0z"/>
    <ellipse cx="816" cy="159" rx="340" ry="250" fill="url(#sunlight)"/>
    <circle cx="815" cy="151" r="95" fill="#ffeb9f"/>
    <g fill="#203f50" opacity=".47">
      <path d="M320 0H820L665 23 624 39 563 42 499 65 300 89ZM1240 0H920l-52 19 149-8-52 14 166-7-52 7 161 15Z"/>
      <path d="m1240 36-101 6-33 19-87 6 66 3-126 13 179 4 102-12ZM489 52l181-16-29 9 85-4-53 12-80 4-12 7-95 6Z"/>
    </g>
    <g fill="#ffd68f" opacity=".65">
      <path d="m490 83 86-8 60 2 23-8 56-5-29 9 61 2-112 7ZM890 109l61-12 74 7-105 2-58 6ZM722 117l-48 5 98-2 25-3ZM847 40l-25 8 104-12Z"/>
    </g>
    <path fill="#ae7055" d="M420 221 555 160 629 188 683 162 699 169 743 149 770 171 787 169 815 182 861 160 876 164 930 122 1040 194 1190 186 1240 220V224H420Z"/>
    <path fill="#ffb366" d="m743 149-16 22-29 18 61-26-14 1ZM930 122l-33 41 18-10-22 29 69-24Z"/>
    <path fill="#705b59" d="M400 226V123L530 99 642 178 677 170 713 196 746 184 782 201 853 185 898 155 928 161 1016 102 1120 225Z"/>
    <path fill="#354858" d="M926 225H769L838 206 857 197 897 193 924 176 968 178 1004 160 1178 100 1240 110V225Z"/>
    <g fill="#294553">
      <path d="M320 110 530 119 607 147 631 173 685 199 717 215 767 225 832 230H320Z"/>
      <Forest x={518} y={122} slope={0.44} count={33} height={22}/>
      <Forest x={680} y={205} slope={0.29} count={13} height={11}/>
    </g>
    <g fill="#172f40">
      <path d="m190 77 240 14 72 64 123 43 15 19 91 19 30 8-237 14H190Z"/>
      <Forest x={499} y={160} slope={0.36} count={29} height={32}/>
      <Forest x={617} y={216} slope={0.21} count={20} height={18}/>
    </g>
    <g fill="#ffcc7d">
      {Array.from({length: 34}, (_, i) => <rect key={i} x={795 + Math.sin(i * 16) * (20 + i) - i}
        y={225 + i * 2.3} height={1.3} width={12 + (i * 19 % 42)} opacity={0.9 - i / 40}/>)}
    </g>
    <g fill="#102939">
      <use href="#bird" x="698" y="112"/><use href="#bird" transform="translate(679 99) scale(.62)"/>
      <use href="#bird" transform="translate(745 92) scale(.65)"/><use href="#bird" transform="translate(719 103) scale(.45)"/>
      <path d="M1240 108 1183 129 1160 153 1125 162 1095 179 971 191 950 200 915 203 886 223 831 243 893 247 936 270 1240 276Z"/>
      <Forest x={1096} y={182} slope={-0.49} count={31} height={54}/>
      <Forest x={888} y={226} slope={-0.41} count={20} height={23}/>
    </g>
    <path fill="#93553b" d="m886 223 30-21 34-3 20-10 116-9-109 17-40 18 13-10-23 3-32 20 10-10Z"/>
    {/* Station d'observation et antenne parabolique */}
    <g fill="#0a1b2a">
      <path d="m963 192 4-25 10-5v-8h47v10h31v16Z"/>
      <path d="m982 158 13-37h13l15 38h-11l-10-30-10 29Z"/>
      <path fill="#263846" d="M995 124h12l2 30h-16Z"/>
      <path fill="#e78342" d="m978 155 13-1-1 9-12 1ZM969 168l7-3-2 23-11 4Z"/>
      <path fill="#ffb55a" d="M997 157h8v3h-8zm11 0h8v3h-8zm21 11h7v3h-7zm10 0h7v3h-7z"/>
      <g transform="translate(988 108) rotate(33)">
        <path d="M-66-7Q-44 35 4 27 45 21 66-7Z"/>
        <path fill="#344657" d="M-65-6Q0 44 65-6Z"/>
        <ellipse cy="-7" rx="66" ry="10" fill="#102332" stroke="#ed9053" strokeWidth="2"/>
        <path d="M-53-7 0-49 52-7M-17-1 0-49 23 1M0-7V-49" fill="none" stroke="#192b37" strokeWidth="2"/>
        <path d="M-5-52H5V-42H-5Z"/>
        <path d="M-42 5Q-21 23 3 25M45 3Q22 21 3 25M26 4Q15 23 3 25M-25 4Q-12 22 3 25" fill="none" stroke="#111f2e" strokeWidth="2"/>
      </g>
      <path d="M1080 182V42m-9 139 9-113 10 113m-15-52 12 17-15 16 17 17m-4-50-12 17 15 16-17 17m4-66 10 15m-1-15-9 15m-3-44h16m-16-10h16m-8-4-40 102m40-102 42 100" fill="none" stroke="#10202d" strokeWidth="2"/>
      <path d="M1075 50h10v8h-10Z"/>
      <circle cx="1080" cy="41" r="6" fill="#ff593c" opacity=".4"/><circle cx="1080" cy="41" r="2.6" fill="#ff5535"/>
      <path d="M1240 184 1108 206 1077 222 1022 226 989 241 968 259 856 278 781 320H1240Z"/>
      <Forest x={963} y={267} slope={-0.46} count={50} height={55}/>
      <Forest x={1110} y={225} slope={-0.39} count={28} height={100}/>
      <path d="M0 320V150L371 141 478 201 549 223 595 251 679 278 724 284 787 320Z"/>
      <Forest x={439} y={187} slope={0.45} count={60} height={67}/>
    </g>
    <path fill="url(#shade)" d="M0 0h1240v320H0z"/>
    <path fill="url(#mesh)" d="M0 0h1240v320H0z"/>
  </svg>;
});
