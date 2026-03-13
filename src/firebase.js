import { initializeApp } from 'firebase/app';
import { getDatabase } from 'firebase/database';

// .env 파일(루트 디렉토리)에 설정된 환경 변수를 가져옵니다.
const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  databaseURL: import.meta.env.VITE_FIREBASE_DATABASE_URL,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID
};

console.log("Firebase Init:", firebaseConfig.projectId ? "환경 변수 로드 완료" : "환경 변수 누락");

const app = initializeApp(firebaseConfig);
export const db = getDatabase(app);
