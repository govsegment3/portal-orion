"use strict";

window.OrionLogin = (() => {
    let busy = false;
    let initialized = false;

    const localSignOut = Auth.out.bind(Auth);

    const firebaseAuth = () => window.OrionFirebase.auth;
    const authService = () => window.OrionFirebaseAuth;
    const sessionBridge = () => window.OrionFirebaseSession;

    // 1. Membersihkan session CRM lokal
    function clearLocal(reason) {
        try {
            localSignOut(reason);
        } catch (error) {
            console.error("[Orion Session]", error);
        } finally {
            sessionBridge().clear();
            sid = null;
            SS.set("kn_sid", null);
        }
    }

    // 2. Membersihkan state tampilan
    function showLogin(step = "in") {
        closeAll();

        S.login = { step };
        S.f = {};
        S.tab = {};
        S.tbl = {};
        S.draft = {};
        S.shellUser = null;

        location.hash = "";

        render();
    }

    // 3. Login menggunakan Firebase
    Auth.login = async function (email, password) {
        await authService().signIn(
            email.trim().toLowerCase(),
            password
        );

        const profile = await authService().getProfile(
            firebaseAuth().currentUser
        );

        sessionBridge().open(profile);

        if (!me()) {
            throw new Error("CRM session could not be established.");
        }

        return "ok";
    };

    // 4. Logout Firebase dan CRM
    Auth.out = async function (reason) {
        if (busy) return;

        busy = true;

        clearLocal(reason);
        showLogin("loading");

        try {
            await authService().signOut();

            showLogin();

            if (reason) {
                toast("You were signed out: " + reason);
            }

        } catch (error) {
            console.error("[Orion Logout]", error);

            showLogin("blocked");

            toast(
                "Firebase sign-out failed. Please retry.",
                1
            );

        } finally {
            busy = false;
        }
    };

    // 5. Reset password melalui Firebase
    Auth.forgot = async function (email) {
        await authService().resetPassword(
            email.trim().toLowerCase()
        );
    };

    // 6. Menonaktifkan autentikasi demo
    function demoDisabled() {
        throw new Invalid(
            "Demo authentication is no longer available."
        );
    }

    Auth.otp = demoDisabled;
    Auth.reset = demoDisabled;

    FORMS.otp = demoDisabled;
    FORMS.reset = demoDisabled;
    FORMS.reseed = demoDisabled;

    ACT.demo = () => {};
    ACT.resend = () => {};
    ACT.reseed = () => {};

    // 7. Menangani submit form login
    FORMS.login = async function (p, dataset, form) {
        if (busy) return;

        busy = true;

        const button = form.querySelector("button[type='submit']");

        if (button) {
            button.disabled = true;
            button.textContent = "Signing in...";
        }

        S.login.email = p.email;

        try {
            await Auth.login(p.email, p.pw);

            enter();

        } catch (error) {
            console.error("[Orion Login]", error);

            clearLocal("Login failed");

            try {
                await authService().signOut();
            } catch (signOutError) {
                console.error(signOutError);
                showLogin("blocked");
                return;
            }

            throw new Invalid(
                "Unable to sign in. Check your credentials or contact your administrator."
            );

        } finally {
            busy = false;

            if (button) {
                button.disabled = false;
                button.textContent = "Sign in";
            }
        }
    };

    // 8. Menangani form forgot password
    FORMS.forgot = async function (p) {
        if (busy) return;

        busy = true;

        try {
            await Auth.forgot(p.email);

            S.login = {
                step: "in",
                email: p.email
            };

            render();

            toast(
                "If the account is registered, a password reset email will be sent."
            );

        } catch (error) {
            console.error("[Orion Password Reset]", error);

            throw new Invalid(
                "Unable to process the password reset request."
            );

        } finally {
            busy = false;
        }
    };

    // 9. Navigasi halaman autentikasi
    ACT.lstep = function (d) {
        if (busy) return;

        if (["in", "forgot"].includes(d.s)) {
            S.login.step = d.s;
            render();
        }
    };

    ACT.logout = () => {
        void Auth.out();
    };

    ACT.retrySignOut = () => {
        void Auth.out();
    };

    // 10. Menonaktifkan perubahan password dan 2FA demo
    API.changePw = () => {
        throw new Invalid(
            "Use Forgot password on the sign-in page."
        );
    };

    API.toggle2fa = () => {
        throw new Invalid(
            "Firebase MFA has not been configured."
        );
    };

    // 11. Memperbarui tampilan login
    loginView = function () {
        const L = S.login;

        const forms = {
            in: `
                <h1>Sign in</h1>

                <p class="mut" style="margin:4px 0 20px">
                    Use your work email and password.
                </p>

                <form data-form="login" class="col">

                    <div class="ferr"></div>

                    ${fi({
                        l: "Email",
                        n: "email",
                        t: "email",
                        req: 1,
                        v: L.email || "",
                        at: 'autocomplete="username" id="lem"'
                    })}

                    ${fi({
                        l: "Password",
                        n: "pw",
                        t: "password",
                        req: 1,
                        at: 'autocomplete="current-password" id="lpw"'
                    })}

                    <button
                        type="submit"
                        class="btn p"
                        style="justify-content:center;padding:10px">
                        Sign in
                    </button>

                    <div>
                        ${lnk(
                            "Forgot password?",
                            "lstep",
                            { s: "forgot" }
                        )}
                    </div>

                </form>
            `,

            forgot: `
                <h1>Reset your password</h1>

                <p class="mut" style="margin:4px 0 18px">
                    Enter your work email to receive a password reset link.
                </p>

                <form data-form="forgot" class="col">

                    <div class="ferr"></div>

                    ${fi({
                        l: "Email",
                        n: "email",
                        t: "email",
                        req: 1,
                        v: L.email || ""
                    })}

                    <button
                        type="submit"
                        class="btn p"
                        style="justify-content:center;padding:10px">
                        Send reset link
                    </button>

                    <div>
                        ${lnk(
                            "Back to sign in",
                            "lstep",
                            { s: "in" }
                        )}
                    </div>

                </form>
            `,

            loading: `
                <h1>Please wait</h1>
                <p class="mut">Checking your session...</p>
            `,

            blocked: `
                <h1>Session error</h1>
                <p class="mut">
                    Unable to end the Firebase session.
                </p>

                <button
                    type="button"
                    class="btn p"
                    data-act="retrySignOut">
                    Retry sign out
                </button>
            `,

            unavailable: `
                <h1>Service unavailable</h1>
                <p class="mut">
                    Firebase could not be initialized.
                    Please reload the page.
                </p>
            `
        };

        return `
            <div class="login">

                <div class="lp">

                    <div class="brand" style="padding:0">
                        ${LOGO}Kanalia CRM
                    </div>

                    <h1>
                        Every customer channel, answered from one inbox.
                    </h1>

                    <p>
                        Conversations, tickets and team performance
                        in one workspace, with access set by role.
                    </p>

                    ${switchboard()}

                    <p class="sm" style="margin-bottom:auto"></p>

                </div>

                <main class="lf1">
                    <div>
                        ${forms[L.step] || forms.in}
                    </div>
                </main>

            </div>
        `;
    };

    // 12. Memulihkan session Firebase ketika website dibuka
    function boot() {
        if (!window.OrionFirebase?.ready) {
            S.login = { step: "unavailable" };
            render();
            return;
        }

        S.login = { step: "loading" };
        render();

        firebaseAuth().onAuthStateChanged(async user => {

            if (!initialized) {
                initialized = true;

                if (!user) {
                    showLogin();
                    return;
                }

                busy = true;

                try {
                    const profile =
                        await authService().getProfile(user);

                    sessionBridge().open(profile);

                    if (!me()) {
                        throw new Error("Invalid CRM session.");
                    }

                    S.login = { step: "in" };

                    if (!location.hash) {
                        location.hash = "#/dashboard";
                    }

                    render();

                } catch (error) {
                    console.error("[Orion Session Restore]", error);

                    clearLocal("Session restore failed");

                    try {
                        await authService().signOut();
                        showLogin();
                    } catch (signOutError) {
                        console.error(signOutError);
                        showLogin("blocked");
                    }

                } finally {
                    busy = false;
                }

                return;
            }

            // Menangani perubahan autentikasi dari Firebase
            if (!busy && sid && !sessionBridge().getProfile()) {
                clearLocal("Firebase session ended");
                showLogin();

                toast("Your session has ended.", 1);
            }
        });
    }

    return { boot };

})();