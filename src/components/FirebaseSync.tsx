import React, { useEffect, useState, useRef } from 'react';
import { auth, db, googleProvider } from '../firebase';
import { signInWithPopup, signOut, User } from 'firebase/auth';
import { doc, setDoc, collection, onSnapshot, deleteDoc, getDocs, writeBatch } from 'firebase/firestore';
import { useStore } from '../store/useStore';
import { SimulationSession, WikiEntry } from '../../types';
import { User as UserIcon, LogOut, RefreshCw, Cloud, CloudOff } from 'lucide-react';

enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId: string | undefined;
    email: string | null | undefined;
    emailVerified: boolean | undefined;
    isAnonymous: boolean | undefined;
    tenantId: string | null | undefined;
    providerInfo: {
      providerId: string;
      displayName: string | null;
      email: string | null;
      photoUrl: string | null;
    }[];
  }
}

function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null) {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    operationType,
    path,
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo: auth.currentUser?.providerData.map(provider => ({
        providerId: provider.providerId,
        displayName: provider.displayName,
        email: provider.email,
        photoUrl: provider.photoURL
      })) || []
    }
  }
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  // We don't throw here to avoid crashing the sync loop, but we log it.
  // In a real app we might want to show a toast.
}

/**
 * Recursively removes undefined values from an object or array.
 * Firestore does not support undefined values.
 */
function removeUndefined(obj: any): any {
  if (Array.isArray(obj)) {
    return obj.map(v => removeUndefined(v));
  } else if (obj !== null && typeof obj === 'object' && !(obj instanceof Date)) {
    return Object.entries(obj).reduce((acc: any, [key, value]) => {
      if (value !== undefined) {
        acc[key] = removeUndefined(value);
      }
      return acc;
    }, {});
  }
  return obj;
}

export const FirebaseSync: React.FC = () => {
    const [user, setUser] = useState<User | null>(null);
    const [isSyncing, setIsSyncing] = useState(false);
    const [lastSyncTime, setLastSyncTime] = useState<number>(0);
    const { simulations, library, setAppState, generationQueue } = useStore();
    
    // Refs to track previous state for diffing/preventing loops
    const localSimulationsRef = useRef<SimulationSession[]>(simulations);
    const localLibraryRef = useRef<WikiEntry[]>(library);
    const localQueueRef = useRef<any[]>(generationQueue);
    const isRemoteUpdate = useRef(false);

    useEffect(() => {
        // Connection Test
        const testConnection = async () => {
            try {
                const { getDocFromServer, doc } = await import('firebase/firestore');
                await getDocFromServer(doc(db, '_connection_test', 'ping'));
                console.log("Firebase: Firestore connection verified.");
            } catch (error: any) {
                if (error.message?.includes('Missing or insufficient permissions')) {
                    console.warn("Firebase: Connection test failed (Permissions). This is expected if rules are strict.");
                } else {
                    console.error("Firebase: Connection test error:", error);
                }
            }
        };
        testConnection();

        let unsubSync: (() => void) | undefined;

        const unsubscribeAuth = auth.onAuthStateChanged(async (u) => {
            if (u) {
                console.log("Firebase: User logged in:", u.uid);
                // Reset the refs so that the next pushChanges sees everything as "new" 
                // and forces an initial upload of local data
                localSimulationsRef.current = [];
                localLibraryRef.current = [];
                setUser(u);
                unsubSync = startSync(u);
            } else {
                console.log("Firebase: User logged out");
                setUser(null);
                if (unsubSync) unsubSync();
            }
        });
        return () => {
            unsubscribeAuth();
            if (unsubSync) unsubSync();
        };
    }, []);

    const startSync = (currentUser: User) => {
        setIsSyncing(true);
        const simsPath = `users/${currentUser.uid}/simulations`;
        const simsRef = collection(db, 'users', currentUser.uid, 'simulations');
        const libraryPath = `users/${currentUser.uid}/library`;
        const libraryRef = collection(db, 'users', currentUser.uid, 'library');
        const queueRef = collection(db, 'users', currentUser.uid, 'generationQueue');
        
        // 1. Listen for Remote Changes (Simulations)
        const unsubSims = onSnapshot(simsRef, (snapshot) => {
            if (snapshot.metadata.hasPendingWrites) return; // Ignore local writes

            const remoteSims: SimulationSession[] = [];
            snapshot.forEach(doc => {
                remoteSims.push(doc.data() as SimulationSession);
            });
            
            setAppState(prev => {
                const currentLocalSims = prev.simulations;
                const mergedSims = [...currentLocalSims];
                let hasChanges = false;

                remoteSims.forEach(remoteSim => {
                    const localIndex = mergedSims.findIndex(s => s.id === remoteSim.id);
                    if (localIndex === -1) {
                        mergedSims.push(remoteSim);
                        hasChanges = true;
                    } else {
                        if (remoteSim.lastModified > mergedSims[localIndex].lastModified) {
                            mergedSims[localIndex] = remoteSim;
                            hasChanges = true;
                        }
                    }
                });

                if (hasChanges) {
                    isRemoteUpdate.current = true;
                    localSimulationsRef.current = mergedSims;
                    return { ...prev, simulations: mergedSims };
                }
                return prev;
            });
            setIsSyncing(false);
        }, (error) => {
            handleFirestoreError(error, OperationType.LIST, simsPath);
            setIsSyncing(false);
        });

        // 2. Listen for Remote Changes (Library/Bookmarks)
        const unsubLibrary = onSnapshot(libraryRef, (snapshot) => {
            if (snapshot.metadata.hasPendingWrites) return;

            const remoteLibrary: WikiEntry[] = [];
            snapshot.forEach(doc => {
                remoteLibrary.push(doc.data() as WikiEntry);
            });

            setAppState(prev => {
                const currentLocalLibrary = prev.library;
                const mergedLibrary = [...currentLocalLibrary];
                let hasChanges = false;

                remoteLibrary.forEach(remoteEntry => {
                    const localIndex = mergedLibrary.findIndex(e => e.id === remoteEntry.id);
                    if (localIndex === -1) {
                        mergedLibrary.push(remoteEntry);
                        hasChanges = true;
                    } else {
                        // WikiEntry doesn't have lastModified, so we just overwrite if different?
                        // Or assume remote is newer if we are syncing
                        if (JSON.stringify(remoteEntry) !== JSON.stringify(mergedLibrary[localIndex])) {
                            mergedLibrary[localIndex] = remoteEntry;
                            hasChanges = true;
                        }
                    }
                });

                if (hasChanges) {
                    isRemoteUpdate.current = true;
                    localLibraryRef.current = mergedLibrary;
                    return { ...prev, library: mergedLibrary };
                }
                return prev;
            });
            setIsSyncing(false);
        }, (error) => {
            handleFirestoreError(error, OperationType.LIST, libraryPath);
            setIsSyncing(false);
        });

        // 3. Listen for Remote Changes (Queue)
        const unsubQueue = onSnapshot(queueRef, (snapshot) => {
            if (snapshot.metadata.hasPendingWrites) return;
            const remoteQueue: any[] = [];
            snapshot.forEach(doc => remoteQueue.push(doc.data()));
            
            setAppState(prev => {
                if (JSON.stringify(remoteQueue) !== JSON.stringify(prev.generationQueue)) {
                    isRemoteUpdate.current = true;
                    localQueueRef.current = remoteQueue;
                    return { ...prev, generationQueue: remoteQueue };
                }
                return prev;
            });
        });

        return () => {
            unsubSims();
            unsubLibrary();
            unsubQueue();
        };
    };

    // 3. Listen for Local Changes and Push to Remote
    useEffect(() => {
        if (!user) return;
        if (isRemoteUpdate.current) {
            isRemoteUpdate.current = false;
            return;
        }

        const pushChanges = async () => {
            // Push Simulations
            const currentSims = simulations;
            const prevSims = localSimulationsRef.current;
            
            for (const sim of currentSims) {
                const prevSim = prevSims.find(s => s.id === sim.id);
                if (!prevSim || sim.lastModified > prevSim.lastModified) {
                    console.log("Firebase: Pushing simulation:", sim.id);
                    setIsSyncing(true);
                    const path = `users/${user.uid}/simulations/${sim.id}`;
                    try {
                        const cleanSim = removeUndefined(sim);
                        await setDoc(doc(db, 'users', user.uid, 'simulations', sim.id), cleanSim);
                    } catch (e) {
                        handleFirestoreError(e, OperationType.WRITE, path);
                    }
                    setIsSyncing(false);
                }
            }

            for (const prevSim of prevSims) {
                if (!currentSims.find(s => s.id === prevSim.id)) {
                    console.log("Firebase: Deleting simulation:", prevSim.id);
                    setIsSyncing(true);
                    const path = `users/${user.uid}/simulations/${prevSim.id}`;
                    try {
                        await deleteDoc(doc(db, 'users', user.uid, 'simulations', prevSim.id));
                    } catch (e) {
                        handleFirestoreError(e, OperationType.DELETE, path);
                    }
                    setIsSyncing(false);
                }
            }
            localSimulationsRef.current = currentSims;

            // Push Library (Bookmarks)
            const currentLibrary = library;
            const prevLibrary = localLibraryRef.current;

            for (const entry of currentLibrary) {
                const prevEntry = prevLibrary.find(e => e.id === entry.id);
                if (!prevEntry || JSON.stringify(entry) !== JSON.stringify(prevEntry)) {
                    console.log("Firebase: Pushing library entry:", entry.id);
                    setIsSyncing(true);
                    const path = `users/${user.uid}/library/${entry.id}`;
                    try {
                        const cleanEntry = removeUndefined(entry);
                        await setDoc(doc(db, 'users', user.uid, 'library', entry.id), cleanEntry);
                    } catch (e) {
                        handleFirestoreError(e, OperationType.WRITE, path);
                    }
                    setIsSyncing(false);
                }
            }

            for (const prevEntry of prevLibrary) {
                if (!currentLibrary.find(e => e.id === prevEntry.id)) {
                    console.log("Firebase: Deleting library entry:", prevEntry.id);
                    setIsSyncing(true);
                    const path = `users/${user.uid}/library/${prevEntry.id}`;
                    try {
                        await deleteDoc(doc(db, 'users', user.uid, 'library', prevEntry.id));
                    } catch (e) {
                        handleFirestoreError(e, OperationType.DELETE, path);
                    }
                    setIsSyncing(false);
                }
            }
            localLibraryRef.current = currentLibrary;

            // Push Queue
            const currentQueue = generationQueue;
            const prevQueue = localQueueRef.current;

            for (const task of currentQueue) {
                const prevTask = prevQueue.find(t => t.id === task.id);
                if (!prevTask || JSON.stringify(task) !== JSON.stringify(prevTask)) {
                    console.log("Firebase: Pushing task:", task.id);
                    try {
                        await setDoc(doc(db, 'users', user.uid, 'generationQueue', task.id), removeUndefined(task));
                    } catch (e) {
                         handleFirestoreError(e, OperationType.WRITE, `users/${user.uid}/generationQueue/${task.id}`);
                    }
                }
            }
            for (const prevTask of prevQueue) {
                if (!currentQueue.find(t => t.id === prevTask.id)) {
                    try {
                        await deleteDoc(doc(db, 'users', user.uid, 'generationQueue', prevTask.id));
                    } catch (e) {
                         handleFirestoreError(e, OperationType.DELETE, `users/${user.uid}/generationQueue/${prevTask.id}`);
                    }
                }
            }
            localQueueRef.current = currentQueue;
        };

        const timeout = setTimeout(pushChanges, 1000);
        return () => clearTimeout(timeout);

    }, [simulations, library, user]);

    const handleLogin = async () => {
        try {
            await signInWithPopup(auth, googleProvider);
        } catch (error: any) {
            console.error("Login failed", error);
            if (error.code === 'auth/unauthorized-domain') {
                const currentDomain = window.location.hostname;
                alert(`CRITICAL: Unauthorized Domain\n\nFirebase is blocking login because this domain is not authorized.\n\nSTEPS TO FIX:\n1. Open Firebase Console (console.firebase.google.com)\n2. Go to Authentication -> Settings -> Authorized Domains\n3. Add this domain: ${currentDomain}\n\nIf you are using the "Shared" link, you may also need to add:\nais-pre-2f6ah5eddktxvny2fosro5-131990690272.asia-southeast1.run.app`);
            } else {
                alert(`Login failed: ${error.message}`);
            }
        }
    };

    const handleLogout = async () => {
        await signOut(auth);
        setUser(null);
    };

    return (
        <div className="flex items-center gap-2">
            {user ? (
                <div className="flex items-center gap-2 bg-[#770000] px-3 py-1 rounded-none border border-white/20">
                    {isSyncing ? (
                        <div className="flex items-center gap-2">
                            <RefreshCw className="animate-spin text-white/70" size={14} />
                            <span className="text-[10px] text-white/70 font-mono uppercase tracking-tighter">Syncing</span>
                        </div>
                    ) : (
                        <div className="flex items-center gap-2">
                            <Cloud className="text-white/70" size={14} />
                            <span className="text-[10px] text-white/70 font-mono uppercase tracking-tighter">Cloud</span>
                        </div>
                    )}
                    <div className="w-px h-3 bg-white/20 mx-1" />
                    <span className="text-xs text-white font-bold hidden md:inline">{user.displayName?.split(' ')[0]}</span>
                    <button onClick={handleLogout} className="text-white/50 hover:text-white ml-1 p-1" title="Sign Out">
                        <LogOut size={14} />
                    </button>
                </div>
            ) : (
                <button 
                    onClick={handleLogin}
                    className="flex items-center gap-2 bg-white text-[#990000] px-3 py-1.5 text-xs font-bold hover:bg-gray-100 border border-transparent hover:border-white transition-colors shadow-sm"
                >
                    <UserIcon size={14} />
                    <span>Sync</span>
                </button>
            )}
        </div>
    );
};
