"use strict";

window.OrionFirebaseSession = (() => {

    let currentProfile = null;
    let watches = [];
    function stopWatches(){ watches.forEach(stop=>stop()); watches=[]; }
    function watchProfile(profile){
        stopWatches();
        const db=window.OrionFirebase.db;
        const pick=(d,keys)=>JSON.stringify(keys.map(k=>d?.[k]));
        const fields=['name','email','roleId','active','legacyId','teams','depts'];
        const staffFields=['name','roleId','active','teams','depts','channels','cap'];
        const own=profile.staffDirectory.find(x=>x.id===profile.legacyId);
        const watch=(ref,initial,keys)=>ref.onSnapshot({includeMetadataChanges:true},snap=>{
            if(currentProfile!==profile || snap.metadata.fromCache)return;
            if(!snap.exists || pick(snap.data(),keys)!==pick(initial,keys)){
                void Auth.out("Your access configuration changed. Sign in again.");
            }
        },error=>{if(currentProfile===profile && error.code==='permission-denied')
            void Auth.out("Access is no longer available.");});
        watches.push(watch(db.collection('users').doc(profile.uid),profile,fields));
        watches.push(watch(db.collection('staff').doc(profile.legacyId),own,staffFields));
    }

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

        window.OrionCloudCatalog.applyOperational(profile.catalog);
        for (const staff of profile.staffDirectory || []) {
            let entry=DB.users.find(u=>u.id===staff.id);
            if(!entry){
                entry={id:staff.id,email:"",phone:"",presence:{s:"Offline",since:now()},
                    overrides:{},failed:0,lockedUntil:0,lastLogin:0,twoFA:false,createdAt:now()};
                DB.users.push(entry);
            }
            Object.assign(entry,staff,{overrides:{}});
        }
        const user=DB.users.find(item=>item.id===profile.legacyId);
        if(!user) throw new Error("Existing user mapping was not found.");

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
            watchProfile(profile);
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
        stopWatches();
        currentProfile = null;
    }

    return {
        resolve,
        open,
        getProfile,
        clear
    };

})();
