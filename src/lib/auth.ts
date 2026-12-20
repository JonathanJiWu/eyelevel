/**
 * The Firebase Auth functions the app uses, without loading Auth with every
 * page (see ./firebaseSdk). Import these instead of "firebase/auth"; types
 * still come from "firebase/auth" (`import type`).
 */
/* eslint-disable @typescript-eslint/no-redeclare -- each class below is a value and a type of the same name, as in the SDK */
import type * as Sdk from "firebase/auth";
import { firebaseSdk, lazyClass, lazyFunction } from "./firebaseSdk";

export const createUserWithEmailAndPassword = lazyFunction("auth", "createUserWithEmailAndPassword");
export const deleteUser = lazyFunction("auth", "deleteUser");
export const getIdToken = lazyFunction("auth", "getIdToken");
export const getIdTokenResult = lazyFunction("auth", "getIdTokenResult");
export const linkWithCredential = lazyFunction("auth", "linkWithCredential");
export const linkWithPopup = lazyFunction("auth", "linkWithPopup");
export const onAuthStateChanged = lazyFunction("auth", "onAuthStateChanged");
export const reauthenticateWithCredential = lazyFunction("auth", "reauthenticateWithCredential");
export const reauthenticateWithPopup = lazyFunction("auth", "reauthenticateWithPopup");
export const reload = lazyFunction("auth", "reload");
export const sendEmailVerification = lazyFunction("auth", "sendEmailVerification");
export const sendPasswordResetEmail = lazyFunction("auth", "sendPasswordResetEmail");
export const signInAnonymously = lazyFunction("auth", "signInAnonymously");
export const signInWithCredential = lazyFunction("auth", "signInWithCredential");
export const signInWithEmailAndPassword = lazyFunction("auth", "signInWithEmailAndPassword");
export const signInWithPopup = lazyFunction("auth", "signInWithPopup");
export const signOut = lazyFunction("auth", "signOut");
export const unlink = lazyFunction("auth", "unlink");
export const updatePassword = lazyFunction("auth", "updatePassword");
export const updateProfile = lazyFunction("auth", "updateProfile");

export const EmailAuthProvider = lazyClass("auth", "EmailAuthProvider");
export type EmailAuthProvider = Sdk.EmailAuthProvider;
export const FacebookAuthProvider = lazyClass("auth", "FacebookAuthProvider");
export type FacebookAuthProvider = Sdk.FacebookAuthProvider;
export const GithubAuthProvider = lazyClass("auth", "GithubAuthProvider");
export type GithubAuthProvider = Sdk.GithubAuthProvider;
export const GoogleAuthProvider = lazyClass("auth", "GoogleAuthProvider");
export type GoogleAuthProvider = Sdk.GoogleAuthProvider;

/** The popup handler for Google, GitHub and Facebook sign-in (web only). */
export const popupRedirectResolver = (): Sdk.PopupRedirectResolver => firebaseSdk().auth.browserPopupRedirectResolver;
