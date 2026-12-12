import { memo } from 'react';

// Fine, scalable contour lines pick up the navy and gold in the supplied mark.
export const Backdrop = memo(function Backdrop() {
  return <div className="backdrop" aria-hidden="true">
    <svg viewBox="0 0 1600 1000" preserveAspectRatio="none" fill="none">
      <defs>
        <linearGradient id="azure" x1="0" x2="1" y1="0" y2="0">
          <stop stopColor="#369cff" />
          <stop offset=".25" stopColor="#3979ff" />
          <stop offset=".55" stopColor="#3866df" />
          <stop offset=".8" stopColor="#2c88ff" />
          <stop offset="1" stopColor="#64ceff" />
        </linearGradient>
        <linearGradient id="gold">
          <stop stopColor="#eeb456" stopOpacity=".28" />
          <stop offset=".25" stopColor="#ffdf93" />
          <stop offset=".65" stopColor="#c08534" stopOpacity=".5" />
          <stop offset="1" stopColor="#ffe4a0" />
        </linearGradient>
      </defs>
      <g stroke="url(#azure)" strokeWidth="1">
        {Array.from({ length: 58 }, (_, i) => <path key={i} opacity={0.05 + (i / 58) ** 2 * 0.55}
          d={`M-100 ${310 + i * 6} C240 ${440 + i * 1.6} 320 ${955 - i * 4.1} 750 ${855 - i * 1.7}
              S1280 ${270 - i * 2.6} 1700 ${275 + i * 6.2}`} />)}
      </g>
      <g stroke="url(#azure)" strokeWidth="0.9">
        {Array.from({ length: 46 }, (_, i) => <path key={i} opacity={0.42 - i * 0.008}
          d={`M-140 ${900 - i * 3} C280 ${850 - i * 10.3} 470 ${388 + i * 6.5} 895 ${624 + i * 4.7}
              S1320 ${970 + i * 1.1} 1740 ${575 - i * 3.8}`} />)}
      </g>
      <g stroke="url(#gold)">
        <path strokeWidth="1.45" d="M-150 469 C265 471 360 935 836 754 S1356 248 1750 442" />
        <path strokeWidth=".85" opacity=".64" d="M-150 447 C265 470 350 887 836 734 S1356 245 1750 476" />
      </g>
    </svg>
  </div>;
});
