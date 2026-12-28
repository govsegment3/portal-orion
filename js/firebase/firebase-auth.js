"use strict";

window.OrionFirebaseAuth = (() => {

    function services() {
        const fb = window.OrionFirebase;

        if (!fb?.ready || !fb.auth || !fb.db) {
            throw new Error("Firebase is not initialized.");
        }

        return fb;
    }

    // Mengambil profil berdasarkan Firebase UID
    async function getProfile(user) {
        const { auth, db } = services();

        if (!user?.uid || auth.currentUser?.uid !== user.uid) {
            throw new Error("Firebase session is not available.");
        }

        const snapshot = await db
            .collection("users")
            .doc(user.uid)
            .get({ source: "server" });

        if (!snapshot.exists) {
            throw new Error("User profile was not found.");
        }

        const profile = snapshot.data();

        if (profile.active !== true) {
            throw new Error("This account is inactive.");
        }

        const validRoles = [
            "agent",
            "backroom",
            "supervisor",
            "admin"
        ];

        if (!validRoles.includes(profile.roleId)) {
            throw new Error("Invalid user role.");
        }

        if (
            typeof profile.legacyId !== "string" ||
            !profile.legacyId.trim()
        ) {
            throw new Error("Legacy ID is missing.");
        }

        if (
            typeof profile.email !== "string" ||
            profile.email.toLowerCase() !==
                user.email?.toLowerCase()
        ) {
            throw new Error("User email does not match.");
        }

        if (
            typeof profile.name !== "string" ||
            !profile.name.trim() ||
            !Array.isArray(profile.teams) ||
            !Array.isArray(profile.depts)
        ) {
            throw new Error("User profile is incomplete.");
        }

        return {
            uid: user.uid,
            legacyId: profile.legacyId,
            name: profile.name,
            email: profile.email,
            roleId: profile.roleId,
            active: profile.active,
            teams: profile.teams,
            depts: profile.depts
        };
    }

    // Login menggunakan Firebase Authentication
    async function signIn(email, password) {
        const { auth } = services();

        const credential =
            await auth.signInWithEmailAndPassword(
                email.trim().toLowerCase(),
                password
            );

        try {
            return await getProfile(credential.user);

        } catch (error) {
            await auth.signOut();
            throw error;
        }
    }

    // Logout Firebase
    async function signOut() {
        const { auth } = services();
        await auth.signOut();
    }

    // Mengirim email reset password
    async function resetPassword(email) {
        const { auth } = services();

        await auth.sendPasswordResetEmail(
            email.trim().toLowerCase()
        );
    }

    return {
        signIn,
        signOut,
        getProfile,
        resetPassword
    };

})();