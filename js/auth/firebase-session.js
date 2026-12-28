"use strict";

window.OrionFirebaseSession = (() => {

    let currentProfile = null;

    // Memetakan pengguna Firebase ke pengguna existing
    function resolve(profile) {
        const firebaseUser =
            window.OrionFirebase?.auth?.currentUser;

        if (
            !profile?.uid ||
            firebaseUser?.uid !== profile.uid
        ) {
            throw new Error("Firebase session is not valid.");
        }

        if (profile.active !== true) {
            throw new Error("User account is inactive.");
        }

        const user = DB.users.find(
            item => item.id === profile.legacyId
        );

        if (!user) {
            throw new Error("Existing user mapping was not found.");
        }

        const role = DB.roles.find(
            item => item.id === profile.roleId
        );

        if (!role) {
            throw new Error("Existing role mapping was not found.");
        }

        return user;
    }

    // Membentuk session yang kompatibel dengan sistem existing
    function open(profile) {
        const user = resolve(profile);

        Object.assign(user, {
            uid: profile.uid,
            name: profile.name,
            email: profile.email,
            roleId: profile.roleId,
            active: profile.active,
            teams: [...profile.teams],
            depts: [...profile.depts]
        });

        currentProfile = profile;

        try {
            Auth.start(user);
            return user;

        } catch (error) {
            currentProfile = null;
            throw error;
        }
    }

    // Mengambil profil Firebase yang sedang aktif
    function getProfile() {
        const firebaseUser =
            window.OrionFirebase?.auth?.currentUser;

        if (
            !currentProfile ||
            firebaseUser?.uid !== currentProfile.uid
        ) {
            return null;
        }

        return currentProfile;
    }

    // Membersihkan referensi profil
    function clear() {
        currentProfile = null;
    }

    return {
        resolve,
        open,
        getProfile,
        clear
    };

})();