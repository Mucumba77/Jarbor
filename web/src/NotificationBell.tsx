import {useState,useEffect} from 'react'
import {Bell} from 'lucide-react'
import {message,RequestError,watchVisible,type Overview,type Session} from './api'
import {number} from './shared'
import './monitoring.css'

export type MonitoringSummary={status:'ok'|'warning'|'critical',unread:number}
export const health={ok:'Normal',warning:'Warnung',critical:'Kritisch'}

export function useLive<T>(api:Session|undefined,info:Overview|undefined,endpoint:string,interval:number){
  const [data,setData]=useState<T>()
  const [failure,setFailure]=useState<{endpoint:string,reason:string}>()
  const [generation,reload]=useState(0)
  useEffect(()=>{
    if(!api||info?.role!=='admin'){setData(undefined);setFailure(undefined);return}
    return watchVisible(async signal=>{
      try{
        const result=await api.get<T>(endpoint,signal)
        if(signal.aborted) return interval
        setData(result)
        setFailure(undefined)
      }catch(e){
        if(signal.aborted) return interval
        if(e instanceof RequestError&&(e.status===401||e.status===403)) setData(undefined)
        setFailure({endpoint,reason:message(e)})
      }
      return interval
    })
  },[api,info,endpoint,interval,generation])
  return {data,error:failure?.endpoint===endpoint?failure.reason:'',refresh:()=>reload(n=>n+1)}
}

export function useMonitoringSummary(session:{api:Session,info:Overview}|null){
  return useLive<MonitoringSummary>(session?.api,session?.info,'/monitoring/summary',30000)
}
export type LiveSummary=ReturnType<typeof useMonitoringSummary>

export function NotificationBell({summary,dashboard}:{summary:LiveSummary,dashboard?:MonitoringSummary}){
  const data=dashboard??summary.data
  const error=!dashboard&&summary.error
  const title=error?'Benachrichtigungen nicht verfügbar':data?
    'Benachrichtigungen · '+number(data.unread)+' offen · '+health[data.status]:'Benachrichtigungen'
  return <a className={'monitor-bell '+(error?'unknown':data?.status||'')} href="#monitoring" aria-label={title} title={title}
    onClick={()=>{if(location.hash==='#monitoring') window.scrollTo(0,0)}}>
    <Bell size={18}/><span aria-live="polite">{error?'?':data?number(data.unread):'…'}</span>
  </a>
}
