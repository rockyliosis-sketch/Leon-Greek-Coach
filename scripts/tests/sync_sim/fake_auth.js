// 假登录，只给 test_sync_sim.mjs 用
const currentUser = { email: 'child@leon-greek-coach.firebaseapp.com', getIdToken: async () => 'fake' };
export const initializeApp = () => ({});
export const initializeAuth = () => ({ currentUser });
export const browserLocalPersistence = {};
export const indexedDBLocalPersistence = {};
export const onAuthStateChanged = (_auth, f) => (setTimeout(() => f(currentUser), 0), () => {});
export const signInWithEmailAndPassword = async () => ({ user: currentUser });
export const signOut = async () => {};
