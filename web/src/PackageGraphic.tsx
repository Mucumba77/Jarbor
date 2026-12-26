/* Exploded package illustration. All projection lines follow the same 2:1 grid. */
export function PackageGraphic(){
  return <svg className="package-graphic" viewBox="0 0 520 520" fill="none" aria-hidden="true">
    <defs>
      <pattern id="grid" width="48" height="24" patternUnits="userSpaceOnUse" x="20" y="12">
        <path d="M0 12 24 0 48 12 24 24Z" stroke="#88EFC5" strokeWidth=".6" opacity=".34"/>
      </pattern>
      <radialGradient id="fade"><stop stopColor="white"/><stop offset="1" stopColor="white" stopOpacity="0"/></radialGradient>
      <mask id="soft"><ellipse cx="260" cy="298" rx="268" ry="206" fill="url(#fade)"/></mask>
      <linearGradient id="topPlate" x2="1" y2="1">
        <stop stopColor="#0E393E"/><stop offset="1" stopColor="#317B73"/>
      </linearGradient>
      <linearGradient id="bottomPlate" x2="0" y2="1">
        <stop stopColor="#132E36"/><stop offset="1" stopColor="#16524F"/>
      </linearGradient>
      <linearGradient id="orangeLeft" x2=".85" y2="1">
        <stop stopColor="#FF994D"/><stop offset="1" stopColor="#F96738"/>
      </linearGradient>
      <linearGradient id="orangeRight" x2=".85" y2="1">
        <stop stopColor="#F46231"/><stop offset="1" stopColor="#C84024"/>
      </linearGradient>
      <g id="layer" strokeLinejoin="round" strokeWidth="1.25">
        <path d="M68 300V321L260 417L452 321V300" fill="#10383C" />
        <path d="M260 396V417"/>
        <path d="M68 300 260 204 452 300 260 396Z"/>
        <path d="M68 300 260 204 452 300 260 396Z" fill="url(#grid)" stroke="none"/>
        <path d="M100 300 260 220 420 300 260 380Z" strokeDasharray="3 5" fill="none" opacity=".6"/>
        <path d="M86 320 106 330M112 333 119 336.5M125 339.5 132 343" strokeWidth="3" strokeLinecap="round"/>
        <circle cx="260" cy="396" r="3" fill="#AFEAC6" stroke="none"/>
        <circle cx="68" cy="300" r="3" fill="#AFEAC6" stroke="none"/>
        <circle cx="452" cy="300" r="3" fill="#AFEAC6" stroke="none"/>
      </g>
    </defs>
    <path d="M0 0H520V520H0z" fill="url(#grid)" mask="url(#soft)"/>
    <g stroke="#74BCAF" opacity=".5" strokeDasharray="4 7"><path d="M68 110V366M260 255V481M452 110V366M260 22V285"/></g>
    <use href="#layer" y="51" fill="url(#bottomPlate)" stroke="#4F978F"/>
    <use href="#layer" y="-16" fill="url(#topPlate)" stroke="#95D5C3"/>
    <path d="M140 283 260 223 380 283 260 343Z" fill="#0B2C32" opacity=".7"/>
    <path d="M140 283 260 223 380 283 260 343Z" stroke="#9DDEC5" strokeDasharray="5 6" opacity=".8"/>
    <g stroke="#ABDDC4" strokeDasharray="4 5"><path d="M140 93V283M260 204V343M380 93V283"/></g>
    <g strokeLinejoin="round">
      <path d="M140 108 260 168 260 280 140 220Z" fill="url(#orangeLeft)"/>
      <path d="M260 168 380 108 380 220 260 280Z" fill="url(#orangeRight)"/>
      <path d="M140 108 260 48 380 108 260 168Z" fill="#FFB573"/>
      <path d="M140 108 260 168 380 108" stroke="#FFE1A8" strokeWidth="1.4"/>
      <path d="M182 87 302 147 338 129 218 69Z" fill="#FFE1AE"/>
      <path d="M302 147V189L310 181 317 182 325 173 330 174 338 167V129Z" fill="#FFB577"/>
      <path d="M200 78 320 138" stroke="#EC8F53"/>
      <path d="M155 179 208 205.5V239L155 212.5Z" fill="#FFE9CA"/>
      <g transform="translate(163 189) skewY(26.56)" stroke="#83301C">
        <path d="M0 0V17M6 0V17M10 0V17M12 0V17M20 0V17M25 0V17M28 0V17M37 0V17"/>
        <path d="M3 0V17M16 0V17M23 0V17M32 0V17" strokeWidth="2.6"/>
      </g>
    </g>
    <g fill="#BCF2DB"><circle cx="68" cy="110" r="3"/><circle cx="452" cy="110" r="3"/></g>
    <g stroke="#FFA36E" strokeWidth="1.8"><path d="M39 184h14m-7-7v14M439 71h18m-9-9v18M426 397h12m-6-6v12"/></g>
  </svg>
}
