/**
 * In the app the Firebase SDK loads on its own (src/lib/firebaseSdk.ts);
 * tests call the data layer directly, so it's registered up front.
 */
import * as auth from "firebase/auth";
import * as firestore from "firebase/firestore";
import { registerFirebaseSdk } from "@/src/lib/firebaseSdk";

registerFirebaseSdk({ auth, firestore });
