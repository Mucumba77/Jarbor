import type { ReactNode } from 'react'
import { FileCode2 } from 'lucide-react'
import type { UsagePom, UsageStep } from './api'
import { Button } from './shared'
import type { SourceProps } from './PomSource'

export type OpenSource=(pom:SourceProps['pom'],button:HTMLButtonElement)=>void
export type PrepareResolution=(pom:UsagePom,button:HTMLButtonElement)=>void
const coordinates=(pom:UsagePom)=>[pom.groupId,pom.artifactId,pom.version].join(':')

export function PomLink({pom,openSource,step}:{pom:SourceProps['pom'],openSource:OpenSource,step?:number}){
  return <Button className="secondary pom-open" onClick={event=>openSource(pom,event.currentTarget)}
    aria-label={'POM-Quelltext · '+(step?'Schritt '+step+' · ':'')+pom.path.split('/').at(-1)+' aus '+pom.repo}>
    <FileCode2/>POM-Quelltext
  </Button>
}

export function PomEntry({pom,openSource,detail,step,prepare}:{
  pom:UsagePom,openSource:OpenSource,detail?:string,step?:number,prepare?:PrepareResolution
}){
  return <>
    <div><strong>{coordinates(pom)}</strong>
      <span>{pom.repo}{detail&&' · '+detail}</span><code>{pom.path}</code></div>
    {prepare?<div className="usage-pom-actions">
      <PomLink pom={pom} openSource={openSource}/>
      <Button className="secondary resolve-open" onClick={event=>prepare(pom,event.currentTarget)}
        aria-label={'Mit Maven prüfen · '+coordinates(pom)+' aus '+pom.repo}>Mit Maven prüfen</Button>
    </div>:<PomLink pom={pom} openSource={openSource} step={step}/>}
  </>
}

export function PathDetails({steps,openSource,children}:{steps:UsageStep[],openSource:OpenSource,children:ReactNode}){
  return <details className="usage-path">
    <summary>Abhängigkeitspfad · {steps.length} {steps.length===1?'Schritt':'Schritte'}</summary>
    <ol role="list" aria-label={'Abhängigkeitspfad ab '+coordinates(steps[0])}>
      {steps.map((step,i)=><li key={i}>
        {i===0?<div><strong>Start · {step.artifactId}</strong></div>:
          <PomEntry pom={step} openSource={openSource} step={i+1}/>}
        <p className="usage-edge">Scope {step.scope} · Endung {step.extension}
          {step.classifier&&' · Classifier '+step.classifier}{step.optional&&' · Optional'}</p>
      </li>)}
      <li className="usage-target"><div>{children}</div></li>
    </ol>
  </details>
}
