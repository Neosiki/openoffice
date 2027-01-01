import type { WorkTexts } from './en'

export const th: WorkTexts = {
  note: {
    started: 'เริ่มเขียนเอกสาร {count} ฉบับแล้ว',
    made: 'สร้าง {name} แล้ว',
    madeAsHwpx: 'สร้าง {name} แล้ว สร้างเป็น .hwp ไม่ได้ จึงเป็น .hwpx',
    asking: 'มี {count} คำถามเกี่ยวกับ {name}',
    stopped: 'เอกสารหยุดแล้ว {count} ฉบับ',
    stoppedCannot: 'เอกสารหยุดแล้ว {count} ฉบับ เพราะแก้ไขในสภาพปัจจุบันไม่ได้',
    allMade: 'สร้างเอกสารใหม่ครบแล้ว {count} ฉบับ',
    startedChanging: 'เริ่มแก้ไขเอกสาร {count} ฉบับแล้ว',
    changed: 'แก้ไข {name} แล้ว {count} แห่ง',
    leftAsWritten: '{count} แห่งใน {name} ที่คุณแก้ไขเองยังคงไว้ตามเดิม',
    nothingToChange: '{name} ไม่มีส่วนที่ต้องแก้ไข',
    allChanged: 'แก้ไขเอกสารครบแล้ว {count} ฉบับ',
    allDone: 'เอกสารเสร็จครบแล้ว {count} ฉบับ',
    waitsUnsaved: '{name} มีการเปลี่ยนแปลงที่ยังไม่ได้บันทึก AI กำลังรอให้คุณบันทึก',
    waitsHeld: 'โปรแกรมอื่นเปิด {name} อยู่ AI กำลังรอให้ปิด',
    waitsDetached: '{name} เปิดอยู่ในหน้าต่างแยก AI กำลังรอให้ปิดหน้าต่างนั้น',
    waitsAiBusy: 'AI กำลังตอบอยู่ในแท็บของ {name} งานนี้รอจนกว่าจะตอบเสร็จ',
    waitsRecovery:
      '{name} มีเนื้อหาที่กู้คืนได้ เปิดเอกสารแล้วเลือกว่าจะทำอย่างไร จากนั้น AI จะทำต่อ',
    waitsSameDocument: '{name} กำลังรอให้งานอื่นในเอกสารเดียวกันเสร็จก่อน',
    answerFailed: 'เขียนคำตอบปิดท้ายไม่ได้',
    reflectOne: 'ปรับตามสิ่งที่เปลี่ยนใน {name}',
    reflectMany: 'ปรับตามสิ่งที่เปลี่ยนในไฟล์ต้นทาง: {count}',
  },
  shell: {
    closingMessage: 'ยังมีเอกสารที่ทำไม่เสร็จ',
    closingDetail:
      'เหลือเอกสารอีก {count} ฉบับ ถ้าปิดตอนนี้ งานจะหยุด และทำต่อได้เมื่อเปิดแอปครั้งถัดไป',
    stopAndClose: 'หยุดแล้วปิด',
    keepWriting: 'ทำงานต่อ',
    notifyAsking: 'มีคำถามเกี่ยวกับ {name}',
    notifyStopped: 'หยุดแล้ว: {names}',
    notifyFinished: 'สร้างเอกสารใหม่ครบแล้ว: {names}',
    notifyDone: 'เอกสารเสร็จครบแล้ว: {names}',
    moreNames: '{names} และอีก {count} ฉบับ',
  },
}
