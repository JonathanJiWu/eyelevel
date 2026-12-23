/**
 * The Firestore functions the app uses, without loading Firestore with every
 * page (see ./firebaseSdk). Import these instead of "firebase/firestore";
 * types still come from "firebase/firestore" (`import type`).
 */
/* eslint-disable @typescript-eslint/no-redeclare -- each class below is a value and a type of the same name, as in the SDK */
import type * as Sdk from "firebase/firestore";
import { lazyClass, lazyFunction } from "./firebaseSdk";

export const addDoc = lazyFunction("firestore", "addDoc");
export const arrayRemove = lazyFunction("firestore", "arrayRemove");
export const arrayUnion = lazyFunction("firestore", "arrayUnion");
export const collection = lazyFunction("firestore", "collection");
export const collectionGroup = lazyFunction("firestore", "collectionGroup");
export const deleteDoc = lazyFunction("firestore", "deleteDoc");
export const deleteField = lazyFunction("firestore", "deleteField");
export const doc = lazyFunction("firestore", "doc");
export const getCountFromServer = lazyFunction("firestore", "getCountFromServer");
export const getDoc = lazyFunction("firestore", "getDoc");
export const getDocs = lazyFunction("firestore", "getDocs");
export const increment = lazyFunction("firestore", "increment");
export const limit = lazyFunction("firestore", "limit");
export const onSnapshot = lazyFunction("firestore", "onSnapshot");
export const orderBy = lazyFunction("firestore", "orderBy");
export const query = lazyFunction("firestore", "query");
export const runTransaction = lazyFunction("firestore", "runTransaction");
export const serverTimestamp = lazyFunction("firestore", "serverTimestamp");
export const setDoc = lazyFunction("firestore", "setDoc");
export const startAfter = lazyFunction("firestore", "startAfter");
export const updateDoc = lazyFunction("firestore", "updateDoc");
export const where = lazyFunction("firestore", "where");
export const writeBatch = lazyFunction("firestore", "writeBatch");

export const FieldPath = lazyClass("firestore", "FieldPath");
export type FieldPath = Sdk.FieldPath;
export const FirestoreError = lazyClass("firestore", "FirestoreError");
export type FirestoreError = Sdk.FirestoreError;
export const Timestamp = lazyClass("firestore", "Timestamp");
export type Timestamp = Sdk.Timestamp;
