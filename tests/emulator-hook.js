// Added to the end of the Firebase scripts the checks serve. Whatever project
// firebase-init.js asks for, the app gets the local copy of Firebase instead.
(() => {
    const init = firebase.initializeApp;
    firebase.initializeApp = () => {
        const app = init.call(firebase, { apiKey: 'demo', projectId: 'demo-koala-mode', authDomain: 'localhost' });
        firebase.auth().useEmulator('http://127.0.0.1:9099', { disableWarnings: true });
        firebase.firestore().useEmulator('127.0.0.1', 8085);
        return app;
    };
})();
