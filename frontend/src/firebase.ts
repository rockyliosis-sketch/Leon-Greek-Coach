import { initializeApp } from "firebase/app";
import { browserLocalPersistence, indexedDBLocalPersistence, initializeAuth } from "firebase/auth";
import { getFirestore, initializeFirestore } from "firebase/firestore";

const firebaseConfig = {
  apiKey: "AIzaSyBi-33g2KtgcmjtieZGs9cAl0TadT4nL_I",
  authDomain: "leon-greek-coach.firebaseapp.com",
  projectId: "leon-greek-coach",
  storageBucket: "leon-greek-coach.firebasestorage.app",
  messagingSenderId: "639077208485",
  appId: "1:639077208485:web:59743689be2d6690e2984c",
  measurementId: "G-WMTQTL32LQ"
};

export const FIREBASE_PROJECT_ID = firebaseConfig.projectId;

// Initialize Firebase
const app = initializeApp(firebaseConfig);

// 登录状态长期存在这台设备上，登录一次即可（先存 IndexedDB，不行再存 localStorage）
export const auth = initializeAuth(app, {
  persistence: [indexedDBLocalPersistence, browserLocalPersistence],
});

// Initialize Cloud Firestore — 自动检测并切换长轮询，防止 iPad/Mac Safari 息屏唤醒或代理环境下 WebChannel 卡死在「同步中…」
export const db = (() => {
  try {
    return initializeFirestore(app, {
      experimentalAutoDetectLongPolling: true,
    });
  } catch {
    return getFirestore(app);
  }
})();
