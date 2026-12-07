import React, {useEffect, useRef} from "react";
import Constants from "expo-constants";
import {useRouter} from "expo-router";
import {useShareIntent} from "expo-share-intent";
import {useShareInbox} from "./shareInbox";
/**
 * Bridges the native iOS/Android share sheet to Afield's source-first inbox.
 * Requires a native development build. Expo Go disables the native hook.
 */
export function ShareBridge() {
  const {hasShareIntent,shareIntent,resetShareIntent,error}=useShareIntent({
    disabled: Constants.appOwnership === "expo",
  });
  const {ready,add}=useShareInbox();
  const router=useRouter();
  const busy=useRef(false);
  useEffect(()=>{
    if(!ready || !hasShareIntent || !shareIntent || busy.current)return;
    busy.current=true;
    const payload={
      text:shareIntent.text,
      webUrl:shareIntent.webUrl,
      meta:shareIntent.meta,
      files:shareIntent.files,
    };
    void add(payload).then(result=>{
      if(result.ok){
        resetShareIntent();
        router.push("/inbox");
      } else {
        console.warn("[Afield share] Unable to save incoming share:",result.message);
      }
    }).catch(e=>console.warn("[Afield share] Error:",e)).finally(()=>{busy.current=false;});
  },[ready,hasShareIntent,shareIntent,add,resetShareIntent,router]);
  useEffect(()=>{if(error)console.warn("[Afield share] Native share error",error);},[error]);
  return null;
}
