import { memo } from 'react';

// Affiche maritime en aplats. La composition est stable même si le menu se redessine.
const ink = '#102f39', sea = '#207581', red = '#ee522c', cream = '#ffefc3';
const noise = (i: number) => Math.abs(Math.sin(i * 819.12 + 37.1) * 3894.7) % 1;
const series = (n: number) => Array.from({length:n}, (_, i) => i);

function Pines({x, y, w, h, count, color = ink}: {x:number;y:number;w:number;h:number;count:number;color?:string}) {
  return <g fill={color}>{series(count).map(i => {
    const k = i / count;
    const size = h * (.22 + .8 * noise(i + x));
    return <path key={i} transform={'translate(' + (x+k*w) + ' ' + (y + Math.cos(k*11)*4) + ') scale(' + size/30 + ')'}
      d="M0-30 4-18 2-19 6-10 3-11 8 0 1-1 1 4H-1V-1L-8 0-3-11-6-10-2-19-4-18Z"/>;
  })}</g>;
}

function Beacon() {
  return <g>
    <path d="M1176 80 757 140 758 174 1178 94Z" fill="#ffefaf" opacity=".21"/>
    <path d="M1178 54V16" stroke={ink} strokeWidth="3" />
    <path fill={red} d="M1179 19q17-9 30-2t29-2l-11 11 8 6q-17 7-30 1t-26 3Z"/>
    <path d="M1150 245 1164 100H1194L1211 245Z" fill={cream}/>
    <path d="M1161 129H1198L1202 161H1158ZM1155 193H1206L1209 222H1152Z" fill={red}/>
    <path d="M1183 103H1196L1214 245H1189Z" fill={ink} opacity=".82"/>
    <path d="M1156 101H1202L1198 113H1160ZM1152 97H1205V102H1152ZM1156 71H1200L1178 51ZM1161 73H1195V97H1161Z" fill={ink}/>
    <rect x="1165" y="76" width="18" height="19" fill="#fff5a8"/>
    <path stroke={cream} strokeWidth="2" d="M1188 77V94"/>
    <path d="M1153 97V87H1204V97M1174 74V97M1176 121V129M1175 170V179M1174 201V210" stroke={ink} strokeWidth="3" fill="none"/>
    <path d="M1072 261V232L1106 216 1141 229V259Z" fill="#f3d9a8"/>
    <path d="M1064 235 1086 212H1127L1153 235Z" fill={red}/>
    <path d="M1103 235 1127 214 1149 235V258H1103Z" fill={ink}/>
    <path d="M1081 240H1088V248H1081ZM1093 240H1100V248H1093Z" fill={sea}/>
    <path d="M1120 237H1128V249H1120Z" fill={cream}/>
    <path d="M1189 244V229H1253V243H1270V260H1140V244Z" fill={ink}/>
    <path d="M1212 240H1247M1212 245H1234" stroke={cream} strokeWidth="3"/>
  </g>;
}

function Freighter({x,y,scale}:{x:number;y:number;scale:number}) {
  return <g transform={'translate('+x+' '+y+') scale('+scale+')'}>
    <path d="M-65 13H102L167 8 185 13H245L179 16H20Z" fill={cream}/>
    <path d="M-36 19H130L16 23Z" fill={ink}/>
    <path d="M-75-11H-46V-5H53V-10H67L64 14H-51Z" fill={ink}/>
    <path d="M-59 7H65V13H-53Z" fill={red}/>
    <path d="M-40-21H28V-5H-40Z" fill="#df612c"/>
    <path d="M-25-20V-6M-8-20V-6M7-20V-6M-39-13H27" stroke={ink} strokeWidth="2"/>
    <path d="M33-6V-32H55V-6ZM27-34H58V-29H27Z" fill={cream}/>
    <path d="M34-31H54V-27H34ZM47-23H56V-6H47ZM39-45H41V-34H39ZM-53-33H-51V-9H-53Z" fill={ink}/>
  </g>;
}

export const Horizon = memo(function Horizon() {
  return <svg className="horizon" viewBox="0 0 1440 420" preserveAspectRatio="xMaxYMid slice" aria-hidden="true">
    <defs>
      <linearGradient id="evening" x2="0" y2="1">
        <stop stopColor="#428692"/><stop offset=".61" stopColor="#f0c687"/><stop offset="1" stopColor="#f7ad65"/>
      </linearGradient>
      <linearGradient id="ocean" x2="0" y2="1">
        <stop stopColor="#50a6a6"/><stop offset="1" stopColor="#165365"/>
      </linearGradient>
      <linearGradient id="shade"><stop stopColor="#0d2c37"/><stop offset="1" stopColor="#0d2c37" stopOpacity="0"/></linearGradient>
      <filter id="paper"><feTurbulence type="fractalNoise" baseFrequency=".67" numOctaves="3" stitchTiles="stitch"/></filter>
    </defs>
    <path fill="url(#evening)" d="M0 0H1440V293H0Z"/>
    <circle cx="995" cy="158" r="118" fill="#ff6939"/>
    <circle cx="995" cy="158" r="133" stroke={cream} strokeWidth="1.2" strokeDasharray="1 5" fill="none"/>
    <g fill={cream}>
      <path d="M808 112H1051L991 107H952Q938 85 910 92Q883 57 841 83Q813 76 797 94L737 101Z"/>
      <path d="M1242 99 1336 90Q1360 64 1389 75Q1418 45 1440 53V102H1242ZM814 121H921L885 125H796ZM1002 158H1118L1206 162H1041ZM1278 112H1440V116Z"/>
    </g>
    <path fill="#cb835b" d="M604 219 762 148 812 174 866 148 935 201 992 185 1064 211 1163 169 1238 184 1345 127 1376 159 1440 89V288H600Z"/>
    <path fill="#5a8884" d="M656 172 750 119 780 143 804 126 873 202 915 192 971 224 1043 219 1143 179 1192 192 1264 139 1309 156 1389 106 1440 154V290H600Z"/>
    <path fill="#ffe2ae" d="M710 151 750 119 780 143 804 126 839 166 805 147 793 154 774 142 757 146 750 132ZM1326 148 1389 106 1440 154 1390 123 1369 143 1373 130Z"/>
    <path fill="#295d66" d="M600 176 726 146 791 201 821 196 898 232 965 250 1041 241 1106 212 1168 234 1254 185 1313 202 1414 154 1440 129V285H600Z"/>
    <path fill="url(#ocean)" d="M0 265H1440V420H0Z"/>
    <path fill="#f3c079" d="M916 265H1110L1064 271H924L947 275H1037L1078 280H879L970 271Z"/>
    {series(175).map(i=><path key={i} fill={i%3===0?ink:cream} opacity={noise(i)*.56+.06}
      transform={'translate('+(560+noise(i+27)*880)+' '+(266+noise(i-13)*153)+')'}
      d={'M0 0h'+(8+noise(i*2)*83)+'l-8 '+(.4+noise(i*4)*2)+'Z'}/>)}
    {series(18).map(i=><path key={i} fill={cream} opacity={1-i*.04}
      d={'M'+(973+noise(i*7)*51-i*2)+' '+(270+i*4.8)+'h'+(17+noise(i)*43)+'l-9 2h-31Z'}/>)}
    <Pines x={654} y={250} w={200} h={50} count={68} color="#15414a"/>
    <path d="M541 212 739 237 849 244 895 270 792 275 843 291 689 324H531Z" fill="#15414a"/>
    <Pines x={1200} y={245} w={246} h={73} count={65}/>
    <Pines x={1055} y={260} w={100} h={28} count={35}/>
    <Beacon/>
    <path d="M1439 170 1389 196 1305 242 1254 225 1222 253 1196 237 1145 246 1108 260 1071 254 1030 281 1042 295 1022 311 1111 315 1153 328 1228 318 1276 340 1383 319 1440 338Z" fill={ink}/>
    <path d="M1022 310 1037 293 1029 280 1071 254 1108 260 1145 246 1197 237 1160 255 1117 269 1091 291 1101 274 1073 274 1054 305ZM1130 315 1161 278 1195 266 1161 299 1158 312Z" fill="#b96340"/>
    <path d="M1029 281 1071 254 1108 260 1145 246 1197 237 1146 252 1110 267 1072 264Z" fill="#f3ae5c"/>
    <path d="M1013 311H1094L1180 332 1111 324ZM1200 315H1254L1282 345 1242 326ZM963 330H1066L1015 334Z" fill={cream}/>
    <Freighter x={906} y={319} scale={.65}/><Freighter x={798} y={370} scale={.96}/>
    <g stroke={ink} fill="none" strokeWidth="3">{[[1019,80],[1046,94],[1003,108],[1286,62],[830,167]].map(([x,y])=>
      <path key={x} transform={'translate('+x+' '+y+')'} d="M-11-4Q-4-5 0 1Q4-6 10-7"/>)}</g>
    <path fill={ink} d="M1440 315 1411 302 1336 339 1263 362 1181 361 1141 392 1052 420H1440Z"/>
    <Pines x={1321} y={354} w={145} h={106} count={42}/><Pines x={1190} y={373} w={142} h={47} count={34}/>
    <path fill="#0d2c37" d="M0 0H678L553 420H0Z"/>
    <path fill="url(#shade)" d="M657 0H806L682 420H533Z"/>
    <g fill="none" stroke="#bcead9" opacity=".17">
      {series(26).map(i=><path key={i} transform={'translate('+(-i*7)+' '+(-i*4)+')'} d="M602-14C520 76 756 71 598 208S573 332 439 500"/>)}
    </g>
    <rect width="100%" height="100%" filter="url(#paper)" opacity=".14" style={{mixBlendMode:'overlay'}}/>
  </svg>;
});
