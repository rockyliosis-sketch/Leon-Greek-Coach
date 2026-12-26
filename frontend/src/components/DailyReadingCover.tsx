import React from 'react';

const Cave = () => (
  <svg viewBox="0 0 640 360" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
    <rect width="640" height="360" fill="#14345a" />
    <rect y="150" width="640" height="110" fill="#235a80" />
    {[[60, 46], [130, 92], [214, 34], [286, 78], [92, 138], [330, 28], [180, 120], [386, 60], [24, 98]].map(([x, y], i) => (
      <circle key={i} cx={x} cy={y} r={i % 3 ? 1.8 : 2.8} fill="#e8f1f7" />
    ))}
    <circle cx="112" cy="70" r="24" fill="#f4e7b8" />
    <circle cx="122" cy="63" r="22" fill="#14345a" />
    <rect y="206" width="640" height="154" fill="#0f4a66" />
    <path d="M70 236h70M180 256h96M40 276h52M226 224h50M130 292h84" stroke="#3f86a3" strokeWidth="3" strokeLinecap="round" />
    <path d="M330 262 356 150 402 112 446 60 520 38 576 74 640 52V360H300z" fill="#0a2136" />
    <path d="M402 112 446 60 520 38 494 104 516 150 470 190 430 166z" fill="#133350" />
    <path d="M418 296c-6-74 20-118 62-118s70 46 62 118z" fill="#5c3312" />
    <path d="M434 296c-4-58 16-92 46-92s54 36 48 92z" fill="#c9771f" />
    <path d="M452 296c-2-40 10-62 28-62s34 24 30 62z" fill="#ffd36b" />
    <path d="M0 330c90-34 190-20 300-34s230 2 340-6v70H0z" fill="#c9a86d" />
    <path d="M420 296h122l-60 40-190 14z" fill="#f0c56f" opacity=".75" />
    {[[392, 316], [364, 326], [334, 326], [304, 337], [272, 335]].map(([x, y], i) => (
      <ellipse key={i} cx={x} cy={y} rx="9" ry="3.6" fill="#7d6036" transform={`rotate(-12 ${x} ${y})`} />
    ))}
    <g fill="#081a2b">
      <circle cx="196" cy="268" r="11" /><path d="M182 330l4-46q10-9 20 0l5 46z" />
      <circle cx="232" cy="280" r="10" /><path d="M221 276q-9 12-3 22l6-8z" /><path d="M217 334l7-40q8-7 16 0l8 40z" />
    </g>
    <path d="M206 296l20-6" stroke="#081a2b" strokeWidth="5" strokeLinecap="round" />
  </svg>
);

const Maze = () => (
  <svg viewBox="0 0 640 360" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
    <rect width="640" height="360" fill="#7a2f1c" />
    <path d="M0 0h640v360H0z M40 360V120Q40 20 140 20h360q100 0 100 100v240z" fill="#b4532c" fillRule="evenodd" />
    <path d="M40 360V120Q40 20 140 20h360q100 0 100 100v240z M120 360V146q0-76 76-76h248q76 0 76 76v214z" fill="#8f3d20" fillRule="evenodd" />
    <path d="M120 360V146q0-76 76-76h248q76 0 76 76v214z M190 330V166q0-52 52-52h156q52 0 52 52v164z" fill="#5f2415" fillRule="evenodd" />
    <path d="M190 330V166q0-52 52-52h156q52 0 52 52v164z" fill="#2b100b" />
    <path d="M0 360 190 322h260l190 38z" fill="#d98a4e" />
    <path d="M60 60h36v14H74v10h14M544 60h36v14h-22v10h14" fill="none" stroke="#f0b27a" strokeWidth="5" />
    <path d="M320 322c-44 0-58-32-54-66-20-12-34-38-26-64 10 20 26 28 44 28 8-9 20-13 36-13s28 4 36 13c18 0 34-8 44-28 8 26-6 52-26 64 4 34-10 66-54 66z" fill="#4a1c12" />
    <circle cx="302" cy="250" r="5" fill="#ffcf5c" /><circle cx="338" cy="250" r="5" fill="#ffcf5c" />
    <g fill="#160806">
      <circle cx="176" cy="226" r="15" /><path d="M162 219q14-20 30 0l-3-20q-14-8-26 2z" />
      <path d="M154 336l6-84q16-14 32 0l8 84h-16l-7-36-7 36z" />
    </g>
    <path d="M190 262l30 10" stroke="#160806" strokeWidth="8" strokeLinecap="round" />
    <circle cx="226" cy="274" r="10" fill="#fff1d6" />
    <path d="M226 284c4 40-40 30-60 48S70 340 20 356" fill="none" stroke="#fff1d6" strokeWidth="3.5" strokeLinecap="round" />
  </svg>
);

const Scene: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <svg viewBox="0 0 640 360" preserveAspectRatio="xMidYMax slice" aria-hidden="true">{children}</svg>
);
const Hull = ({ x, y, k = 1, c = '#7a4320' }: { x: number; y: number; k?: number; c?: string }) => (
  <path transform={`translate(${x} ${y}) scale(${k})`} d="M-120 0h240q-14 52-60 56H-62Q-108 50-120 0z" fill={c} />
);
const Person = ({ x, y, k = 1, c = '#14263a' }: { x: number; y: number; k?: number; c?: string }) => (
  <g transform={`translate(${x} ${y}) scale(${k})`} fill={c}><circle cy="-52" r="12" /><path d="M-15 0l4-34q11-10 22 0l4 34z" /></g>
);

const MapCover = () => (
  <Scene>
    <rect width="640" height="360" fill="#6b4526" />
    <path d="M0 90h640M0 190h640M0 290h640" stroke="#5a381d" strokeWidth="5" />
    <g transform="rotate(-4 320 190)">
      <path d="M104 74l206-10 8 30-14 26 16 34-12 34 14 36-16 34 10 34-212 6z" fill="#f1d38f" />
      <path d="M340 64l196 14 4 212-200-2-10-32 16-34-14-36 14-34-16-32 14-28z" fill="#f5dca1" />
      <path d="M150 232c24-70 66-92 118-78 26 8 30 30 20 52-18 38-96 56-138 26z" fill="#7fa36a" />
      <path d="M372 210c10-50 60-84 108-64 40 18 36 74 0 92-40 20-118 24-108-28z" fill="#7fa36a" />
      <path d="M196 206q60 44 110 4t110-20" fill="none" stroke="#a03a23" strokeWidth="6" strokeDasharray="14 11" />
      <path d="M418 170l28 28m0-28l-28 28" stroke="#a03a23" strokeWidth="9" strokeLinecap="round" />
      <path d="M152 110h34m-17-17v34" stroke="#8a5a2b" strokeWidth="5" />
    </g>
  </Scene>
);
const Boat = () => (
  <Scene>
    <rect width="640" height="360" fill="#8fcbe0" />
    <circle cx="112" cy="84" r="36" fill="#ffe39a" />
    <path d="M420 208q90-96 220-70v90H420z" fill="#6f9a5b" />
    <path d="M534 144v-52" stroke="#5b3a1e" strokeWidth="10" /><circle cx="534" cy="78" r="34" fill="#3f7a45" />
    <rect y="206" width="640" height="154" fill="#2e86a8" />
    <Person x={214} y={240} c="#7a2f1c" /><Person x={258} y={240} k={1.15} /><Person x={304} y={240} k={0.85} c="#a8651a" /><Person x={342} y={240} k={0.8} c="#4b2a63" />
    <Hull x={278} y={236} k={1.15} c="#1f5fa8" />
    <path d="M0 296q40-20 80 0t80 0 80 0 80 0 80 0 80 0 80 0 80 0v64H0z" fill="#22708f" />
    <path d="M470 292q34-52 78-24-22 0-30 26z" fill="#35586b" />
  </Scene>
);
const Chest = () => (
  <Scene>
    <rect width="640" height="360" fill="#27466b" />
    <path d="M320 180 60 0h520z" fill="#ffd97a" opacity=".28" /><path d="M320 200 190 0h260z" fill="#ffe9ae" opacity=".4" />
    <rect y="286" width="640" height="74" fill="#c9a86d" />
    <path d="M188 150q132-78 264 0l-14 34H202z" fill="#8a5227" />
    <rect x="196" y="196" width="248" height="112" rx="8" fill="#a3642f" />
    <path d="M196 226h248M240 196v112M400 196v112" stroke="#6b3d1a" strokeWidth="8" />
    <rect x="300" y="212" width="40" height="44" rx="6" fill="#ffd36b" /><circle cx="320" cy="230" r="6" fill="#4a2a10" />
    <path d="M262 196l30-44 66 14-12 30z" fill="#fff6df" /><Hull x={392} y={176} k={0.24} c="#1f5fa8" /><path d="M392 176v-32l20 26z" fill="#fff" />
  </Scene>
);
const Sail = () => (
  <Scene>
    <rect width="640" height="360" fill="#f0a35e" />
    <circle cx="470" cy="196" r="58" fill="#ffe0a0" />
    <rect y="210" width="640" height="150" fill="#2f5876" />
    <path d="M300 236V60" stroke="#3a2212" strokeWidth="9" />
    <path d="M222 76h156q24 60 0 116H222q22-58 0-116z" fill="#15151c" />
    <Hull x={300} y={222} k={1.25} c="#5c2f17" />
    <path d="M0 290q40-18 80 0t80 0 80 0 80 0 80 0 80 0 80 0 80 0v70H0z" fill="#244962" />
    <path d="M0 360V150l70-26 60 60 10 80 40 96z" fill="#5b3b2c" /><Person x={78} y={138} k={0.95} c="#2b1810" />
  </Scene>
);
const Wing = ({ flip = false }: { flip?: boolean }) => (
  <g transform={flip ? 'scale(-1 1)' : undefined} fill="#fffaf0">
    <path d="M10-24q60-60 150-46-6 24-30 28 14 6 4 20-14 10-34 6 6 14-10 20-20 6-34-6-4 14-20 12-18-6-26-34z" />
  </g>
);
const Wings = () => (
  <Scene>
    <rect width="640" height="360" fill="#5fb1dc" />
    <circle cx="500" cy="80" r="54" fill="#ffd35c" />
    <path d="M500 4V-10M500 170v-18M424 80h-20M596 80h20M446 26l-14-14M554 26l14-14M446 134l-14 14M554 134l14 14" stroke="#ffd35c" strokeWidth="9" strokeLinecap="round" />
    <rect y="286" width="640" height="74" fill="#22708f" />
    <path d="M40 300q70-52 150 0z" fill="#8aa35f" />
    <g transform="translate(376 156) rotate(-14)"><Wing /><Wing flip /><Person x={0} y={22} c="#7a2f1c" /></g>
    <g transform="translate(180 208) scale(.78)"><Wing /><Wing flip /><Person x={0} y={22} /></g>
    <path d="M430 214q8 12 0 22M456 236q8 12 0 22" stroke="#fffaf0" strokeWidth="6" strokeLinecap="round" fill="none" />
  </Scene>
);
const Lion = () => (
  <Scene>
    <rect width="640" height="360" fill="#e8b765" />
    <path d="M0 250 140 96l90 80 120-130 150 150 70-60 70 70v150H0z" fill="#b0763a" />
    <rect y="290" width="640" height="70" fill="#7f5427" />
    <circle cx="410" cy="196" r="104" fill="#7a3b17" /><circle cx="410" cy="200" r="70" fill="#e09a3e" />
    <circle cx="352" cy="142" r="20" fill="#e09a3e" /><circle cx="468" cy="142" r="20" fill="#e09a3e" />
    <circle cx="386" cy="190" r="8" fill="#2b1408" /><circle cx="434" cy="190" r="8" fill="#2b1408" />
    <path d="M396 214h28l-14 16z" fill="#2b1408" /><path d="M410 230v8q-14 16-28 4m28-4q14 16 28 4" stroke="#2b1408" strokeWidth="5" fill="none" strokeLinecap="round" />
    <Person x={160} y={306} k={2} c="#2b1408" /><path d="M186 252l44-58" stroke="#2b1408" strokeWidth="13" strokeLinecap="round" /><circle cx="234" cy="188" r="15" fill="#2b1408" />
  </Scene>
);
const COVERS: Record<string, React.FC> = { cave: Cave, maze: Maze, map: MapCover, boat: Boat, chest: Chest, sail: Sail, wings: Wings, lion: Lion };

export const DailyReadingCover: React.FC<{ kind: string }> = ({ kind }) => {
  const Cover = COVERS[kind] || Cave;
  return <Cover />;
};
