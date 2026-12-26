import './jarbor-brand.css'

const harbor=new URL('./jarbor-harbor.svg',import.meta.url).href

export function JarborBrand(){
  return <span className="brand jarbor-brand">
    <img src="/jarbor.svg" alt="" width="40" height="40"/>
    <span className="jarbor-word">
      <span>Jarbor</span>
      <svg viewBox="0 0 125 32" fill="currentColor" fillRule="evenodd" aria-hidden="true" focusable="false">
        <path d="M13.8 3H20V19.6C20 26 16.2 29.6 9.9 29.6 4.1 29.6.4 26.2.1 20.4H6C6.2 22.9 7.6 24.3 10 24.3 12.6 24.3 13.8 22.8 13.8 19.8Z"/>
        <path d="M38.8 9.5H44V29H38.8L38.4 26.3Q36.4 29.5 32 29.5C26.6 29.5 23 25.3 23 19.3S26.7 9 32.1 9Q36.4 9 38.4 12.1ZM28.8 19.3C28.8 22.6 30.7 24.5 33.6 24.5S38.4 22.4 38.4 19.3 36.5 14 33.6 14 28.8 16 28.8 19.3Z"/>
        <path d="M48 9.5H53.2L53.6 13Q55.4 8.8 61 9.3V14.9C56.2 14.3 53.8 16.3 53.8 20.4V29H48Z"/>
        <path d="M64 2H69.8V11.8C71.2 9.9 73.1 9 76 9 81.5 9 85 13.4 85 19.3S81.4 29.5 76 29.5Q71.8 29.5 69.5 26.3L69.2 29H64ZM69.6 19.3C69.6 22.4 71.5 24.5 74.4 24.5S79.2 22.6 79.2 19.3 77.3 14 74.4 14 69.6 16.2 69.6 19.3Z"/>
        <path d="M87.2 19.3C87.2 13.2 91.5 9 97.9 9S108.5 13.2 108.5 19.3 104.2 29.5 97.9 29.5 87.2 25.3 87.2 19.3ZM93 19.3C93 22.5 94.9 24.5 97.9 24.5S102.7 22.5 102.7 19.3 100.8 14 97.9 14 93 16.1 93 19.3Z"/>
        <path d="M112 9.5H117.2L117.6 13Q119.4 8.8 125 9.3V14.9C120.2 14.3 117.8 16.3 117.8 20.4V29H112Z"/>
      </svg>
    </span>
  </span>
}

export function JarborScene(){
  return <img className="jarbor-scene" src={harbor} width="600" height="360" alt="" draggable={false}/>
}
