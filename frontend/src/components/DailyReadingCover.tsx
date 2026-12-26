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

export const DailyReadingCover: React.FC<{ kind: string }> = ({ kind }) => (kind === 'cave' ? <Cave /> : <Maze />);
