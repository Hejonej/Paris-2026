import React, {useState} from "react";
import {View,Text,Pressable,ScrollView,TextInput,Linking,Alert} from "react-native";
import {useRouter} from "expo-router";
import {Ionicons} from "@expo/vector-icons";
import {useShareInbox} from "../shareInbox";
import {useTrips} from "../store";
import {ui} from "../theme";
import {extractSafeUrl} from "../shareCapture";

export default function ShareInboxScreen() {
  const router=useRouter();
  const {items,ready,error,add,assign,remove}=useShareInbox();
  const {trips}=useTrips();
  const [text,setText]=useState("");
  const [message,setMessage]=useState("");
  const [busy,setBusy]=useState(false);
  const [editingId,setEditingId]=useState("");
  async function capture() {
    if(busy || !text.trim())return;
    setBusy(true);
    const result=await add({text:text.trim()});
    setBusy(false);setMessage(result.message);
    if(result.ok)setText("");
  }
  return <ScrollView style={{flex:1,backgroundColor:ui.bg}} contentContainerStyle={{paddingHorizontal:20,paddingTop:22,paddingBottom:100}}>
    <View style={{flexDirection:"row",justifyContent:"space-between",alignItems:"center",marginBottom:14}}>
      <Text style={{color:ui.muted,fontSize:12,letterSpacing:1.6}}>AFIELD · CAPTURE</Text>
      <Pressable accessibilityRole="button" onPress={()=>router.dismissTo("/chapters")} style={{padding:10}}>
        <Ionicons name="close" size={22} color={ui.ink}/>
      </Pressable>
    </View>
    <Text accessibilityRole="header" style={{fontSize:29,fontWeight:"700",color:ui.ink,marginBottom:8}}>내 보관함</Text>
    <Text style={{fontSize:14,lineHeight:22,color:ui.muted,marginBottom:24}}>여행을 정하기 전에도 저장할 수 있어요. SNS에서 공유한 링크와 메모를 먼저 모아두세요.</Text>
    <Text style={{fontSize:14,fontWeight:"600",color:ui.ink,marginBottom:8}}>링크 또는 메모 저장</Text>
    <TextInput
      value={text} onChangeText={setText} multiline maxLength={12000}
      accessibilityLabel="저장할 링크 또는 메모"
      placeholder="Instagram, 샤오홍슈, 웹 링크나 메모 붙여넣기"
      placeholderTextColor={ui.muted}
      style={{minHeight:80,textAlignVertical:"top",borderWidth:1,borderColor:ui.line,borderRadius:10,padding:12,color:ui.ink,fontSize:15,backgroundColor:ui.surface,marginBottom:12}}
    />
    <Pressable accessibilityRole="button" disabled={!text.trim()||busy||!ready} onPress={capture}
      style={{height:48,borderRadius:9,backgroundColor:ui.ink,alignItems:"center",justifyContent:"center",opacity:!text.trim()||busy?0.4:1,marginBottom:12}}>
      <Text style={{color:"white",fontWeight:"600",fontSize:15}}>{busy?"저장 중":"보관함에 저장"}</Text>
    </Pressable>
    {!!(message||error)&&<Text accessibilityRole="alert" style={{color:error?ui.danger:ui.muted,fontSize:13,marginBottom:16}}>{error||message}</Text>}
    <View style={{marginTop:14,marginBottom:10,flexDirection:"row",justifyContent:"space-between",alignItems:"center"}}>
      <Text style={{color:ui.ink,fontSize:20,fontWeight:"700"}}>저장한 콘텐츠</Text>
      <Text style={{color:ui.muted,fontSize:13}}>{items.length}개</Text>
    </View>
    {!ready&&<Text style={{color:ui.muted}}>보관함을 불러오는 중…</Text>}
    {ready&&items.length===0&&<View style={{paddingVertical:30,borderTopWidth:1,borderColor:ui.line}}>
      <Text style={{color:ui.muted,lineHeight:23}}>아직 저장된 콘텐츠가 없어요. 공유 메뉴에서 Afield를 선택하거나 위에 링크를 붙여넣어 주세요.</Text>
    </View>}
    {items.map(item=><View key={item.id} style={{paddingVertical:17,borderBottomWidth:1,borderColor:ui.line}}>
      <Text numberOfLines={2} style={{fontSize:17,fontWeight:"600",color:ui.ink,marginBottom:5}}>{item.title}</Text>
      <Text style={{fontSize:12,color:ui.muted,marginBottom:8}}>{item.source} · {new Date(item.createdAt).toLocaleDateString("ko-KR")}</Text>
      {item.text ? <Text numberOfLines={2} style={{fontSize:13,lineHeight:20,color:ui.muted,marginBottom:10}}>{item.text}</Text>:null}
      {item.needsAttachmentImport&&<Text style={{fontSize:12,lineHeight:19,color:ui.danger,marginBottom:8}}>파일 공유 정보만 수신했어요. 원본 사진·영상은 아직 저장되지 않았으므로 원본 앱에서 보관해 주세요.</Text>}
      <View style={{flexDirection:"row",flexWrap:"wrap",alignItems:"center",gap:10}}>
        {!!item.url&&<Pressable accessibilityRole="link" onPress={()=>Linking.openURL(item.url).catch(()=>setMessage("원본을 열지 못했어요."))} style={{paddingVertical:8}}>
          <Text style={{color:ui.blue,fontSize:14,fontWeight:"600"}}>원본 보기 ↗</Text>
        </Pressable>}
        <Pressable accessibilityRole="button" onPress={()=>setEditingId(editingId===item.id?"":item.id)} style={{paddingVertical:8}}>
          <Text style={{color:ui.ink,fontSize:14,fontWeight:"600"}}>{item.tripId ? (trips.find(t=>t.id===item.tripId)?.name||"연결한 여행") : "여행 미지정"} ▾</Text>
        </Pressable>
        <Pressable accessibilityRole="button" onPress={()=>Alert.alert("보관함에서 삭제","원본 SNS 게시물은 삭제되지 않아요.",[
          {text:"취소",style:"cancel"},
          {text:"삭제",style:"destructive",onPress:()=>{void remove(item.id).then(r=>setMessage(r.message));}},
        ])} style={{paddingVertical:8,marginLeft:"auto"}}>
          <Text style={{color:ui.muted,fontSize:13}}>삭제</Text>
        </Pressable>
      </View>
      {editingId===item.id&&<View style={{backgroundColor:ui.subtle,padding:12,borderRadius:9,marginTop:7,gap:4}}>
        <Text style={{fontSize:13,color:ui.muted,marginBottom:6}}>이 콘텐츠를 어느 여행에서 검토할까요?</Text>
        {[{id:"",name:"여행 미지정"},...trips.map(t=>({id:t.id,name:t.name}))].map(t=><Pressable key={t.id} accessibilityRole="button" onPress={()=>{void assign(item.id,t.id||undefined).then(r=>{setMessage(r.message);if(r.ok)setEditingId("");});}}
          style={{minHeight:42,justifyContent:"center"}}>
          <Text style={{color:ui.ink,fontSize:15}}>{item.tripId===(t.id||undefined)?"✓ ":""}{t.name}</Text>
        </Pressable>)}
        <Text style={{fontSize:12,lineHeight:18,color:ui.muted}}>여행에 분류해도 실제 장소나 일정이 자동 생성되지는 않아요.</Text>
      </View>}
    </View>)}
  </ScrollView>;
}
