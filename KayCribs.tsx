import React, { useState, useEffect, useMemo } from 'react';
import { 
  Home, Search, User, MessageSquare, PlusCircle, 
  MapPin, DollarSign, Shield, CheckCircle, Menu, X, 
  LogOut, LayoutDashboard, Briefcase, Heart, Send,
  ChevronLeft, ChevronRight, Image as ImageIcon, Filter, Star
} from 'lucide-react';
import { initializeApp } from 'firebase/app';
import { 
  getAuth, 
  signInWithCustomToken, 
  signInAnonymously, 
  onAuthStateChanged, 
  signOut,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  updateProfile
} from 'firebase/auth';
import { 
  getFirestore, 
  collection, 
  addDoc, 
  query, 
  where, 
  onSnapshot, 
  orderBy, 
  serverTimestamp, 
  doc, 
  updateDoc,
  deleteDoc,
  setDoc,
  getDoc
} from 'firebase/firestore';

// --- Configuration ---
const firebaseConfig = JSON.parse(__firebase_config);
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
const appId = typeof __app_id !== 'undefined' ? __app_id : 'kaycribs-default';

// --- Types ---
type UserRole = 'buyer' | 'seller';

interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  role: UserRole;
  phone?: string;
  isVerified?: boolean;
  address?: string;
  idNumber?: string;
  createdAt: any;
}

interface Property {
  id: string;
  sellerId: string;
  sellerName: string;
  sellerVerified: boolean;
  title: string;
  description: string;
  price: number;
  location: string;
  type: 'flat' | 'duplex' | 'land' | 'shop' | 'bungalow';
  status: 'rent' | 'sale';
  images: string[];
  features: string[];
  createdAt: any;
}

interface Chat {
  id: string;
  participants: string[]; // [uid1, uid2]
  participantNames: Record<string, string>;
  lastMessage: string;
  lastMessageTime: any;
  propertyId?: string;
  propertyTitle?: string;
}

interface Message {
  id: string;
  senderId: string;
  text: string;
  timestamp: any;
}

// --- Mock Data Helpers ---
const MOCK_IMAGES = [
  "https://images.unsplash.com/photo-1600596542815-2a4d9f0152ba?auto=format&fit=crop&w=800&q=80",
  "https://images.unsplash.com/photo-1512917774080-9991f1c4c750?auto=format&fit=crop&w=800&q=80",
  "https://images.unsplash.com/photo-1600585154340-be6161a56a0c?auto=format&fit=crop&w=800&q=80",
  "https://images.unsplash.com/photo-1600607687939-ce8a6c25118c?auto=format&fit=crop&w=800&q=80",
  "https://images.unsplash.com/photo-1600047509807-ba8f99d2cdde?auto=format&fit=crop&w=800&q=80"
];

const getRandomImage = () => MOCK_IMAGES[Math.floor(Math.random() * MOCK_IMAGES.length)];

// --- Components ---

const LoadingSpinner = () => (
  <div className="flex justify-center items-center p-8">
    <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-emerald-600"></div>
  </div>
);

const Badge = ({ children, color = 'emerald' }: { children: React.ReactNode, color?: string }) => (
  <span className={`px-2 py-1 text-xs font-semibold rounded-full bg-${color}-100 text-${color}-800`}>
    {children}
  </span>
);

export default function KayCribsApp() {
  // --- State ---
  const [user, setUser] = useState<any>(null);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [view, setView] = useState<'home' | 'browse' | 'details' | 'legal' | 'auth' | 'dashboard' | 'chat'>('home');
  const [properties, setProperties] = useState<Property[]>([]);
  const [selectedProperty, setSelectedProperty] = useState<Property | null>(null);
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  
  // Dashboard/Chat State
  const [myChats, setMyChats] = useState<Chat[]>([]);
  const [activeChat, setActiveChat] = useState<Chat | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);

  // Filter State
  const [filters, setFilters] = useState({
    type: 'all',
    status: 'all',
    maxPrice: '',
    location: ''
  });

  // --- Auth & Init ---
  useEffect(() => {
    let unsubscribeAuth: () => void;

    const initAuth = async () => {
      try {
        if (typeof __initial_auth_token !== 'undefined' && __initial_auth_token) {
          await signInWithCustomToken(auth, __initial_auth_token);
        } else {
          await signInAnonymously(auth);
        }

        unsubscribeAuth = onAuthStateChanged(auth, async (currentUser) => {
          setUser(currentUser);
          if (currentUser) {
            // Fetch User Profile with updated path structure
            // Path: artifacts/{appId}/public/data/users/{uid} (6 segments - valid doc)
            const userDocRef = doc(db, 'artifacts', appId, 'public', 'data', 'users', currentUser.uid);
            try {
              const snap = await getDoc(userDocRef);
              if (snap.exists()) {
                setUserProfile(snap.data() as UserProfile);
              }
            } catch (e) {
              console.error("Error fetching profile:", e);
            }
          } else {
            setUserProfile(null);
          }
          setLoading(false);
        });

      } catch (err) {
        console.error("Auth init failed", err);
        setLoading(false);
      }
    };
    
    initAuth();

    return () => {
      if (unsubscribeAuth) unsubscribeAuth();
    };
  }, []);

  // --- Data Fetching ---

  // Fetch Properties (Public) - Wait for user to be authenticated to avoid permission errors
  useEffect(() => {
    if (!user) return;

    const q = query(
      collection(db, 'artifacts', appId, 'public', 'data', 'properties'),
      orderBy('createdAt', 'desc')
    );
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const props = snapshot.docs.map(d => ({ id: d.id, ...d.data() } as Property));
      setProperties(props);
    }, (err) => console.error("Prop fetch error", err));
    return () => unsubscribe();
  }, [user]);

  // Fetch Chats (If logged in)
  useEffect(() => {
    if (!user) {
      setMyChats([]);
      return;
    }
    
    const q = query(collection(db, 'artifacts', appId, 'public', 'data', 'chats'));
    
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const chats = snapshot.docs
        .map(d => ({ id: d.id, ...d.data() } as Chat))
        .filter(c => c.participants && c.participants.includes(user.uid));
      setMyChats(chats);
    }, (err) => console.error("Chat fetch error", err));

    return () => unsubscribe();
  }, [user]);

  // Fetch Messages for Active Chat
  useEffect(() => {
    if (!activeChat || !user) return;
    
    // Using a safe collection name for messages
    const q = query(
      collection(db, 'artifacts', appId, 'public', 'data', `chat_messages_${activeChat.id}`),
      orderBy('timestamp', 'asc')
    );
    const unsubscribe = onSnapshot(q, (snapshot) => {
      setMessages(snapshot.docs.map(d => ({ id: d.id, ...d.data() } as Message)));
    }, (err) => console.error("Message fetch error", err));
    return () => unsubscribe();
  }, [activeChat, user]);

  // --- Actions ---

  const handleAuth = async (e: React.FormEvent, formData: any) => {
    e.preventDefault();
    setLoading(true);
    setError('');

    try {
      let userCred;
      if (authMode === 'login') {
        userCred = await signInWithEmailAndPassword(auth, formData.email, formData.password);
      } else {
        userCred = await createUserWithEmailAndPassword(auth, formData.email, formData.password);
        
        // Create Profile
        const newProfile: UserProfile = {
          uid: userCred.user.uid,
          email: formData.email,
          displayName: formData.displayName,
          role: formData.role,
          phone: formData.phone,
          address: formData.address,
          isVerified: Math.random() > 0.5, // Random verification for demo
          createdAt: serverTimestamp()
        };
        
        // Save to public users collection with fixed path
        // artifacts/{appId}/public/data/users/{uid}
        await setDoc(doc(db, 'artifacts', appId, 'public', 'data', 'users', userCred.user.uid), newProfile);
        
        await updateProfile(userCred.user, { displayName: formData.displayName });
        setUserProfile(newProfile);
      }
      setView('dashboard');
    } catch (err: any) {
      console.error(err);
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleLogout = async () => {
    await signOut(auth);
    setView('home');
    setUserProfile(null);
  };

  const handlePostProperty = async (propData: any) => {
    if (!user || !userProfile) return;
    setLoading(true);
    try {
      const newProp = {
        ...propData,
        sellerId: user.uid,
        sellerName: userProfile.displayName || 'Unknown Agent',
        sellerVerified: userProfile.isVerified,
        createdAt: serverTimestamp(),
        // Ensure price is number
        price: Number(propData.price)
      };
      await addDoc(collection(db, 'artifacts', appId, 'public', 'data', 'properties'), newProp);
      setSuccessMsg("Property posted successfully!");
      setTimeout(() => setSuccessMsg(''), 3000);
      setView('dashboard');
    } catch (err: any) {
      console.error(err);
      setError("Failed to post property.");
    } finally {
      setLoading(false);
    }
  };

  const handleStartChat = async (sellerId: string, sellerName: string, propertyId?: string, propertyTitle?: string) => {
    if (!user) {
      setView('auth');
      return;
    }
    
    // Check if chat already exists
    const existingChat = myChats.find(c => c.participants.includes(sellerId) && c.participants.includes(user.uid));
    
    if (existingChat) {
      setActiveChat(existingChat);
      setView('chat');
    } else {
      // Create new chat
      const newChatData = {
        participants: [user.uid, sellerId],
        participantNames: {
          [user.uid]: userProfile?.displayName || 'User',
          [sellerId]: sellerName
        },
        lastMessage: 'Chat started',
        lastMessageTime: serverTimestamp(),
        propertyId: propertyId || null,
        propertyTitle: propertyTitle || null
      };
      const docRef = await addDoc(collection(db, 'artifacts', appId, 'public', 'data', 'chats'), newChatData);
      setActiveChat({ id: docRef.id, ...newChatData } as Chat);
      setView('chat');
    }
  };

  const handleSendMessage = async (text: string) => {
    if (!activeChat || !user) return;
    try {
      // Add message
      await addDoc(collection(db, 'artifacts', appId, 'public', 'data', `chat_messages_${activeChat.id}`), {
        senderId: user.uid,
        text,
        timestamp: serverTimestamp()
      });
      // Update chat
      await updateDoc(doc(db, 'artifacts', appId, 'public', 'data', 'chats', activeChat.id), {
        lastMessage: text,
        lastMessageTime: serverTimestamp()
      });
    } catch (err) {
      console.error("Msg send failed", err);
    }
  };

  // --- Filter Logic ---
  const filteredProperties = useMemo(() => {
    return properties.filter(p => {
      const matchType = filters.type === 'all' || p.type === filters.type;
      const matchStatus = filters.status === 'all' || p.status === filters.status;
      const matchPrice = !filters.maxPrice || p.price <= Number(filters.maxPrice);
      const matchLoc = !filters.location || p.location.toLowerCase().includes(filters.location.toLowerCase());
      return matchType && matchStatus && matchPrice && matchLoc;
    });
  }, [properties, filters]);

  // --- Sub-Components ---

  const Navbar = () => (
    <nav className="bg-white border-b border-gray-100 sticky top-0 z-50">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex justify-between h-16 items-center">
          <div className="flex items-center cursor-pointer" onClick={() => setView('home')}>
            <div className="h-8 w-8 bg-emerald-600 rounded-lg flex items-center justify-center mr-2">
              <Home className="text-white h-5 w-5" />
            </div>
            <span className="text-2xl font-bold font-poppins text-gray-900">Kay<span className="text-emerald-600">Cribs</span></span>
          </div>
          
          <div className="hidden md:flex space-x-8">
            <button onClick={() => setView('home')} className={`text-sm font-medium ${view === 'home' ? 'text-emerald-600' : 'text-gray-500 hover:text-gray-900'}`}>Home</button>
            <button onClick={() => setView('browse')} className={`text-sm font-medium ${view === 'browse' ? 'text-emerald-600' : 'text-gray-500 hover:text-gray-900'}`}>Browse Properties</button>
            <button onClick={() => setView('legal')} className={`text-sm font-medium ${view === 'legal' ? 'text-emerald-600' : 'text-gray-500 hover:text-gray-900'}`}>Legal Services</button>
          </div>

          <div className="flex items-center space-x-4">
            {user ? (
              <>
                <button onClick={() => setView('chat')} className="p-2 text-gray-400 hover:text-emerald-600 relative">
                  <MessageSquare className="h-6 w-6" />
                  {myChats.length > 0 && <span className="absolute top-1 right-1 h-2 w-2 bg-red-500 rounded-full"></span>}
                </button>
                <button onClick={() => setView('dashboard')} className="flex items-center space-x-2 text-gray-700 hover:text-emerald-600">
                   <div className="h-8 w-8 rounded-full bg-emerald-100 flex items-center justify-center text-emerald-700 font-bold">
                     {userProfile?.displayName?.charAt(0) || 'U'}
                   </div>
                </button>
              </>
            ) : (
              <button 
                onClick={() => setView('auth')}
                className="bg-emerald-600 text-white px-5 py-2 rounded-full text-sm font-medium hover:bg-emerald-700 transition"
              >
                Sign In
              </button>
            )}
          </div>
        </div>
      </div>
    </nav>
  );

  const Hero = () => (
    <div className="relative bg-emerald-900 overflow-hidden">
      <div className="absolute inset-0">
        <img 
          src="https://images.unsplash.com/photo-1560518883-ce09059eeffa?ixlib=rb-4.0.3&auto=format&fit=crop&w=1920&q=80" 
          alt="Modern Architecture" 
          className="w-full h-full object-cover opacity-20"
        />
      </div>
      <div className="relative max-w-7xl mx-auto py-24 px-4 sm:px-6 lg:px-8 text-center sm:text-left">
        <h1 className="text-4xl tracking-tight font-extrabold text-white sm:text-5xl md:text-6xl font-poppins">
          <span className="block">Find Your Dream</span>
          <span className="block text-emerald-400">Nigerian Home Today</span>
        </h1>
        <p className="mt-3 text-base text-gray-300 sm:mt-5 sm:text-lg sm:max-w-xl sm:mx-0 md:mt-5 md:text-xl">
          Verified listings, secure transactions, and expert legal support. KayCribs is your trusted partner in Nigerian real estate.
        </p>
        <div className="mt-5 sm:mt-8 sm:flex sm:justify-center lg:justify-start">
          <div className="rounded-md shadow">
            <button onClick={() => setView('browse')} className="w-full flex items-center justify-center px-8 py-3 border border-transparent text-base font-medium rounded-md text-emerald-900 bg-emerald-100 hover:bg-emerald-200 md:py-4 md:text-lg md:px-10">
              Browse Properties
            </button>
          </div>
          <div className="mt-3 sm:mt-0 sm:ml-3">
            <button onClick={() => setView('legal')} className="w-full flex items-center justify-center px-8 py-3 border border-transparent text-base font-medium rounded-md text-white bg-emerald-800 hover:bg-emerald-700 md:py-4 md:text-lg md:px-10">
              Legal Services
            </button>
          </div>
        </div>
      </div>
    </div>
  );

  const PropertyCard = ({ property }: { property: Property }) => (
    <div className="group bg-white rounded-xl shadow-sm hover:shadow-lg transition-all duration-200 overflow-hidden border border-gray-100 flex flex-col h-full">
      <div className="relative h-48 overflow-hidden cursor-pointer" onClick={() => { setSelectedProperty(property); setView('details'); }}>
        <img 
          src={property.images?.[0] || getRandomImage()} 
          alt={property.title} 
          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
        />
        <div className="absolute top-3 right-3 bg-white/90 backdrop-blur px-2 py-1 rounded text-xs font-bold text-emerald-700 uppercase tracking-wide">
          {property.status}
        </div>
        <div className="absolute bottom-3 left-3 bg-gradient-to-t from-black/60 to-transparent p-1 rounded text-white font-bold">
           ₦{property.price.toLocaleString()}
        </div>
      </div>
      <div className="p-5 flex flex-col flex-grow">
        <div className="flex justify-between items-start">
          <h3 className="text-lg font-bold text-gray-900 line-clamp-1">{property.title}</h3>
        </div>
        <div className="flex items-center text-gray-500 text-sm mt-2 mb-3">
          <MapPin className="h-4 w-4 mr-1" />
          <span className="line-clamp-1">{property.location}</span>
        </div>
        <div className="mt-auto pt-4 border-t border-gray-100 flex justify-between items-center">
          <div className="flex items-center text-xs text-gray-500">
            {property.type.toUpperCase()}
          </div>
          <button 
            onClick={() => handleStartChat(property.sellerId, property.sellerName, property.id, property.title)}
            className="text-emerald-600 hover:text-emerald-700 text-sm font-medium flex items-center"
          >
            Chat <MessageSquare className="h-4 w-4 ml-1" />
          </button>
        </div>
      </div>
    </div>
  );

  const AuthView = () => (
    <div className="min-h-[80vh] flex items-center justify-center bg-gray-50 py-12 px-4 sm:px-6 lg:px-8">
      <div className="max-w-md w-full space-y-8 bg-white p-8 rounded-2xl shadow-xl">
        <div className="text-center">
          <h2 className="text-3xl font-extrabold text-gray-900 font-poppins">
            {authMode === 'login' ? 'Welcome Back' : 'Create Account'}
          </h2>
          <p className="mt-2 text-sm text-gray-600">
            {authMode === 'login' ? "Sign in to manage your properties or view favorites" : "Join KayCribs to buy or sell safely"}
          </p>
        </div>
        
        <form className="mt-8 space-y-6" onSubmit={(e) => {
          const formData = new FormData(e.target as HTMLFormElement);
          const data: any = Object.fromEntries(formData);
          handleAuth(e, data);
        }}>
          {error && <div className="bg-red-50 text-red-600 p-3 rounded text-sm">{error}</div>}
          
          <div className="rounded-md shadow-sm -space-y-px">
            {authMode === 'register' && (
              <>
                <div className="mb-4">
                  <label className="block text-sm font-medium text-gray-700 mb-1">Account Type</label>
                  <div className="grid grid-cols-2 gap-4">
                    <label className="cursor-pointer">
                      <input type="radio" name="role" value="buyer" className="peer sr-only" defaultChecked />
                      <div className="rounded-lg border-2 border-gray-200 peer-checked:border-emerald-500 peer-checked:bg-emerald-50 p-3 text-center transition-all">
                        <span className="text-sm font-medium text-gray-900">Buyer</span>
                      </div>
                    </label>
                    <label className="cursor-pointer">
                      <input type="radio" name="role" value="seller" className="peer sr-only" />
                      <div className="rounded-lg border-2 border-gray-200 peer-checked:border-emerald-500 peer-checked:bg-emerald-50 p-3 text-center transition-all">
                        <span className="text-sm font-medium text-gray-900">Seller</span>
                      </div>
                    </label>
                  </div>
                </div>
                <div className="grid grid-cols-1 gap-4 mb-4">
                   <input name="displayName" type="text" required className="appearance-none rounded-md relative block w-full px-3 py-2 border border-gray-300 placeholder-gray-500 text-gray-900 focus:outline-none focus:ring-emerald-500 focus:border-emerald-500 focus:z-10 sm:text-sm" placeholder="Full Name" />
                   <input name="phone" type="tel" required className="appearance-none rounded-md relative block w-full px-3 py-2 border border-gray-300 placeholder-gray-500 text-gray-900 focus:outline-none focus:ring-emerald-500 focus:border-emerald-500 focus:z-10 sm:text-sm" placeholder="Phone Number" />
                   <input name="address" type="text" required className="appearance-none rounded-md relative block w-full px-3 py-2 border border-gray-300 placeholder-gray-500 text-gray-900 focus:outline-none focus:ring-emerald-500 focus:border-emerald-500 focus:z-10 sm:text-sm" placeholder="Address" />
                </div>
              </>
            )}
            <div className="space-y-4">
              <input name="email" type="email" required className="appearance-none rounded-md relative block w-full px-3 py-2 border border-gray-300 placeholder-gray-500 text-gray-900 focus:outline-none focus:ring-emerald-500 focus:border-emerald-500 focus:z-10 sm:text-sm" placeholder="Email address" />
              <input name="password" type="password" required className="appearance-none rounded-md relative block w-full px-3 py-2 border border-gray-300 placeholder-gray-500 text-gray-900 focus:outline-none focus:ring-emerald-500 focus:border-emerald-500 focus:z-10 sm:text-sm" placeholder="Password" />
            </div>
            {authMode === 'register' && (
              <div className="mt-4 p-4 bg-yellow-50 rounded-md border border-yellow-100">
                <div className="flex">
                  <Shield className="h-5 w-5 text-yellow-400" />
                  <div className="ml-3">
                    <h3 className="text-sm font-medium text-yellow-800">Verification Required</h3>
                    <div className="mt-2 text-xs text-yellow-700">
                      To maintain safety, you'll need to upload a Government ID later in your dashboard.
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>

          <div>
            <button type="submit" disabled={loading} className="group relative w-full flex justify-center py-2 px-4 border border-transparent text-sm font-medium rounded-md text-white bg-emerald-600 hover:bg-emerald-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-emerald-500">
              {loading ? 'Processing...' : (authMode === 'login' ? 'Sign In' : 'Create Account')}
            </button>
          </div>
          
          <div className="text-center">
             <button 
               type="button"
               onClick={() => setAuthMode(authMode === 'login' ? 'register' : 'login')}
               className="text-sm text-emerald-600 hover:text-emerald-500 font-medium"
             >
               {authMode === 'login' ? "Don't have an account? Sign Up" : "Already have an account? Sign In"}
             </button>
          </div>
        </form>
      </div>
    </div>
  );

  const Dashboard = () => {
    if (!user || !userProfile) return <div className="p-10 text-center">Loading Profile...</div>;
    
    return (
      <div className="max-w-7xl mx-auto py-6 sm:px-6 lg:px-8">
        <div className="px-4 py-6 sm:px-0">
          <div className="bg-white shadow rounded-lg mb-6 p-6">
             <div className="flex items-center justify-between">
                <div className="flex items-center">
                  <div className="h-16 w-16 bg-emerald-100 rounded-full flex items-center justify-center text-2xl font-bold text-emerald-700">
                    {userProfile.displayName.charAt(0)}
                  </div>
                  <div className="ml-4">
                    <h2 className="text-2xl font-bold text-gray-900">{userProfile.displayName}</h2>
                    <div className="flex items-center text-sm text-gray-500">
                      <span className="capitalize mr-2">{userProfile.role} Account</span>
                      {userProfile.isVerified ? (
                        <span className="flex items-center text-emerald-600"><CheckCircle className="h-4 w-4 mr-1"/> Verified</span>
                      ) : (
                        <span className="text-yellow-500">Pending Verification</span>
                      )}
                    </div>
                  </div>
                </div>
                <button onClick={handleLogout} className="flex items-center text-red-600 hover:bg-red-50 px-3 py-2 rounded-md transition">
                  <LogOut className="h-5 w-5 mr-2" /> Sign Out
                </button>
             </div>
          </div>

          {userProfile.role === 'seller' && (
            <div className="bg-white shadow rounded-lg p-6">
              <h3 className="text-lg font-medium text-gray-900 mb-4 flex items-center">
                <PlusCircle className="h-5 w-5 mr-2 text-emerald-600" /> Post New Property
              </h3>
              {successMsg && <div className="bg-green-50 text-green-700 p-3 rounded mb-4">{successMsg}</div>}
              <form onSubmit={(e) => {
                e.preventDefault();
                const formData = new FormData(e.target as HTMLFormElement);
                const data: any = Object.fromEntries(formData);
                // Mock image handling - usually we upload to cloud storage
                // Here we just use a random high quality house image if they leave it empty, or use the one they pasted
                const img = data.imageUrl || getRandomImage(); 
                handlePostProperty({
                  ...data,
                  images: [img]
                });
                (e.target as HTMLFormElement).reset();
              }} className="grid grid-cols-1 md:grid-cols-2 gap-6">
                
                <div className="md:col-span-2">
                  <label className="block text-sm font-medium text-gray-700">Property Title</label>
                  <input name="title" required type="text" className="mt-1 block w-full rounded-md border-gray-300 shadow-sm focus:border-emerald-500 focus:ring-emerald-500 p-2 border" placeholder="e.g. Luxury 4 Bedroom Duplex in Lekki" />
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700">Price (₦)</label>
                  <input name="price" required type="number" className="mt-1 block w-full rounded-md border-gray-300 shadow-sm focus:border-emerald-500 focus:ring-emerald-500 p-2 border" />
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700">Location</label>
                  <input name="location" required type="text" className="mt-1 block w-full rounded-md border-gray-300 shadow-sm focus:border-emerald-500 focus:ring-emerald-500 p-2 border" placeholder="e.g. Victoria Island, Lagos" />
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700">Type</label>
                  <select name="type" className="mt-1 block w-full rounded-md border-gray-300 shadow-sm focus:border-emerald-500 focus:ring-emerald-500 p-2 border">
                    <option value="flat">Flat / Apartment</option>
                    <option value="duplex">Duplex</option>
                    <option value="bungalow">Bungalow</option>
                    <option value="land">Land</option>
                    <option value="shop">Shop / Commercial</option>
                  </select>
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700">Status</label>
                  <select name="status" className="mt-1 block w-full rounded-md border-gray-300 shadow-sm focus:border-emerald-500 focus:ring-emerald-500 p-2 border">
                    <option value="rent">For Rent</option>
                    <option value="sale">For Sale</option>
                  </select>
                </div>

                <div className="md:col-span-2">
                  <label className="block text-sm font-medium text-gray-700">Description</label>
                  <textarea name="description" required rows={4} className="mt-1 block w-full rounded-md border-gray-300 shadow-sm focus:border-emerald-500 focus:ring-emerald-500 p-2 border" placeholder="Describe the property features, condition, etc."></textarea>
                </div>
                
                <div className="md:col-span-2">
                   <label className="block text-sm font-medium text-gray-700">Image URL (Optional)</label>
                   <div className="flex gap-2">
                     <input name="imageUrl" type="url" className="mt-1 block w-full rounded-md border-gray-300 shadow-sm focus:border-emerald-500 focus:ring-emerald-500 p-2 border" placeholder="Paste a link to an image, or leave blank for a random placeholder" />
                     <div className="mt-1 p-2 bg-gray-100 rounded text-xs text-gray-500 flex items-center">
                       <ImageIcon size={16} className="mr-1"/> Simulated Upload
                     </div>
                   </div>
                </div>

                <div className="md:col-span-2">
                  <button type="submit" disabled={loading} className="w-full bg-emerald-600 text-white p-3 rounded-md hover:bg-emerald-700 font-bold shadow-lg transition transform hover:-translate-y-0.5">
                    {loading ? 'Publishing...' : 'Publish Listing'}
                  </button>
                </div>
              </form>
            </div>
          )}

          <div className="mt-8">
             <h3 className="text-xl font-bold text-gray-900 mb-4">Your Recent Activity</h3>
             {myChats.length === 0 ? (
               <div className="bg-white p-6 rounded-lg shadow text-center text-gray-500">
                 No messages yet. {userProfile.role === 'buyer' ? 'Start browsing to chat with agents!' : 'Post properties to get inquiries!'}
               </div>
             ) : (
               <div className="bg-white shadow rounded-lg divide-y divide-gray-100">
                  {myChats.map(chat => {
                    // Identify other participant
                    const otherId = chat.participants.find(id => id !== user.uid) || 'unknown';
                    const name = chat.participantNames[otherId] || 'User';
                    return (
                      <div key={chat.id} onClick={() => { setActiveChat(chat); setView('chat'); }} className="p-4 hover:bg-gray-50 cursor-pointer flex justify-between items-center transition">
                        <div>
                           <div className="font-bold text-gray-900">{name}</div>
                           <div className="text-sm text-gray-500">{chat.propertyTitle ? `Re: ${chat.propertyTitle}` : 'General Inquiry'}</div>
                           <div className="text-sm text-gray-400 mt-1 truncate max-w-xs">{chat.lastMessage}</div>
                        </div>
                        <ChevronRight className="text-gray-300" />
                      </div>
                    )
                  })}
               </div>
             )}
          </div>
        </div>
      </div>
    );
  };

  const PropertyDetailsView = () => {
    if (!selectedProperty) return null;
    return (
      <div className="max-w-7xl mx-auto py-8 px-4 sm:px-6 lg:px-8">
        <button onClick={() => setView('browse')} className="mb-4 flex items-center text-gray-500 hover:text-emerald-600">
          <ChevronLeft className="h-5 w-5" /> Back to Listings
        </button>
        
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
          {/* Images */}
          <div className="h-96 lg:h-[600px] bg-gray-200 rounded-2xl overflow-hidden shadow-lg relative">
            <img 
              src={selectedProperty.images[0]} 
              alt={selectedProperty.title} 
              className="w-full h-full object-cover"
            />
            <div className="absolute top-4 left-4">
              <span className={`px-4 py-2 rounded-lg text-sm font-bold uppercase text-white shadow-md ${selectedProperty.status === 'rent' ? 'bg-blue-600' : 'bg-emerald-600'}`}>
                For {selectedProperty.status}
              </span>
            </div>
          </div>

          {/* Info */}
          <div className="space-y-6">
            <div>
              <h1 className="text-3xl font-extrabold text-gray-900 font-poppins">{selectedProperty.title}</h1>
              <div className="flex items-center mt-2 text-gray-500">
                <MapPin className="h-5 w-5 mr-2 text-emerald-600" />
                {selectedProperty.location}
              </div>
            </div>

            <div className="flex items-baseline text-emerald-700 font-bold">
              <span className="text-4xl">₦{selectedProperty.price.toLocaleString()}</span>
              {selectedProperty.status === 'rent' && <span className="text-lg text-gray-500 font-normal ml-1">/ year</span>}
            </div>

            <div className="bg-gray-50 p-6 rounded-xl border border-gray-100">
              <h3 className="font-bold text-gray-900 mb-2">Description</h3>
              <p className="text-gray-600 leading-relaxed whitespace-pre-line">{selectedProperty.description}</p>
            </div>

            <div className="flex flex-wrap gap-3">
              <Badge>{selectedProperty.type.toUpperCase()}</Badge>
              <Badge color="blue">VERIFIED LISTING</Badge>
            </div>

            {/* Seller Card */}
            <div className="border border-gray-200 rounded-xl p-6 flex items-center justify-between shadow-sm">
               <div className="flex items-center">
                 <div className="h-12 w-12 bg-emerald-100 rounded-full flex items-center justify-center text-emerald-800 font-bold text-lg">
                   {selectedProperty.sellerName.charAt(0)}
                 </div>
                 <div className="ml-4">
                   <div className="font-bold text-gray-900 flex items-center">
                     {selectedProperty.sellerName}
                     {selectedProperty.sellerVerified && <CheckCircle className="h-4 w-4 text-emerald-500 ml-1" />}
                   </div>
                   <div className="text-sm text-gray-500">Verified Agent</div>
                 </div>
               </div>
               <button 
                 onClick={() => handleStartChat(selectedProperty.sellerId, selectedProperty.sellerName, selectedProperty.id, selectedProperty.title)}
                 className="bg-emerald-600 text-white px-6 py-3 rounded-lg font-medium hover:bg-emerald-700 transition flex items-center shadow-lg shadow-emerald-200"
               >
                 <MessageSquare className="h-5 w-5 mr-2" />
                 Chat Now
               </button>
            </div>

            {/* Disclaimer */}
            <div className="bg-yellow-50 border border-yellow-100 p-4 rounded-lg flex items-start">
               <Shield className="h-6 w-6 text-yellow-500 flex-shrink-0 mt-0.5" />
               <div className="ml-3">
                 <h4 className="text-sm font-bold text-yellow-800">Safety Tip</h4>
                 <p className="text-xs text-yellow-700 mt-1">Never pay for a property before physical inspection. Use KayCribs Legal Services to verify documents before making transfers.</p>
               </div>
            </div>
          </div>
        </div>
      </div>
    );
  };

  const LegalServicesView = () => (
    <div className="bg-white">
      <div className="bg-emerald-900 py-24 px-4 sm:px-6 lg:px-8 text-center">
        <h1 className="text-4xl font-extrabold text-white font-poppins mb-4">KayCribs Legal & Verification</h1>
        <p className="text-emerald-100 max-w-2xl mx-auto text-lg">Don't get scammed. Let our team of legal experts verify land titles, prepare agreements, and secure your transaction.</p>
      </div>

      <div className="max-w-7xl mx-auto py-16 px-4 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-10">
           <div className="p-8 border border-gray-200 rounded-2xl hover:shadow-xl transition text-center group">
             <div className="w-16 h-16 bg-emerald-100 text-emerald-600 rounded-full flex items-center justify-center mx-auto mb-6 group-hover:scale-110 transition-transform">
               <Shield className="h-8 w-8" />
             </div>
             <h3 className="text-xl font-bold text-gray-900 mb-3">Title Verification</h3>
             <p className="text-gray-500 mb-6">We conduct thorough searches at the land registry to ensure the property is free from government acquisition and litigation.</p>
             <button className="text-emerald-600 font-bold hover:underline">Request Search →</button>
           </div>
           
           <div className="p-8 border border-gray-200 rounded-2xl hover:shadow-xl transition text-center group">
             <div className="w-16 h-16 bg-emerald-100 text-emerald-600 rounded-full flex items-center justify-center mx-auto mb-6 group-hover:scale-110 transition-transform">
               <Briefcase className="h-8 w-8" />
             </div>
             <h3 className="text-xl font-bold text-gray-900 mb-3">Agreement Drafting</h3>
             <p className="text-gray-500 mb-6">Our lawyers draft watertight Deed of Assignments, Tenancy Agreements, and Contract of Sale documents.</p>
             <button className="text-emerald-600 font-bold hover:underline">Get a Quote →</button>
           </div>

           <div className="p-8 border border-gray-200 rounded-2xl hover:shadow-xl transition text-center group">
             <div className="w-16 h-16 bg-emerald-100 text-emerald-600 rounded-full flex items-center justify-center mx-auto mb-6 group-hover:scale-110 transition-transform">
               <MapPin className="h-8 w-8" />
             </div>
             <h3 className="text-xl font-bold text-gray-900 mb-3">Physical Inspection</h3>
             <p className="text-gray-500 mb-6">Can't be there? We send a surveyor to physically inspect the land coordinates and boundaries on your behalf.</p>
             <button className="text-emerald-600 font-bold hover:underline">Book Surveyor →</button>
           </div>
        </div>
        
        <div className="mt-16 bg-gray-50 rounded-2xl p-8 sm:p-12 text-center">
           <h2 className="text-2xl font-bold text-gray-900 mb-4">Ready to secure your investment?</h2>
           <button className="bg-emerald-600 text-white px-8 py-4 rounded-lg font-bold hover:bg-emerald-700 transition">Contact Legal Team</button>
        </div>
      </div>
    </div>
  );

  const ChatView = () => {
    if (!activeChat) return <div className="p-10 text-center">Select a chat from your dashboard</div>;
    const otherId = activeChat.participants.find(id => id !== user.uid) || 'unknown';
    const otherName = activeChat.participantNames[otherId] || 'User';

    return (
      <div className="max-w-4xl mx-auto h-[calc(100vh-64px)] flex flex-col bg-white shadow-xl">
        {/* Chat Header */}
        <div className="p-4 border-b border-gray-200 flex items-center justify-between bg-white z-10">
          <div className="flex items-center">
            <button onClick={() => setView('dashboard')} className="mr-4 text-gray-500 md:hidden"><ChevronLeft /></button>
            <div className="h-10 w-10 bg-emerald-100 rounded-full flex items-center justify-center font-bold text-emerald-700">
              {otherName.charAt(0)}
            </div>
            <div className="ml-3">
              <h3 className="font-bold text-gray-900">{otherName}</h3>
              {activeChat.propertyTitle && <p className="text-xs text-gray-500">Inquiry: {activeChat.propertyTitle}</p>}
            </div>
          </div>
        </div>

        {/* Messages */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4 bg-gray-50">
          {messages.map((msg) => {
             const isMe = msg.senderId === user.uid;
             return (
               <div key={msg.id} className={`flex ${isMe ? 'justify-end' : 'justify-start'}`}>
                 <div className={`max-w-[75%] px-4 py-2 rounded-2xl ${isMe ? 'bg-emerald-600 text-white rounded-br-none' : 'bg-white text-gray-800 shadow-sm rounded-bl-none'}`}>
                   {msg.text}
                 </div>
               </div>
             )
          })}
        </div>

        {/* Input */}
        <div className="p-4 bg-white border-t border-gray-200">
           <form onSubmit={(e) => {
             e.preventDefault();
             const form = e.target as HTMLFormElement;
             const input = form.elements.namedItem('msg') as HTMLInputElement;
             if (input.value.trim()) {
               handleSendMessage(input.value);
               input.value = '';
             }
           }} className="flex gap-2">
             <input name="msg" autoComplete="off" className="flex-1 border border-gray-300 rounded-full px-4 py-2 focus:outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500" placeholder="Type a message..." />
             <button type="submit" className="bg-emerald-600 text-white p-2 rounded-full hover:bg-emerald-700 transition">
               <Send className="h-5 w-5" transform="translate(-1, 1)" />
             </button>
           </form>
        </div>
      </div>
    );
  };

  const BrowseView = () => (
    <div className="max-w-7xl mx-auto py-8 px-4 sm:px-6 lg:px-8">
      {/* Filters */}
      <div className="bg-white p-4 rounded-xl shadow-sm border border-gray-100 mb-8 sticky top-20 z-10">
         <div className="flex flex-col md:flex-row gap-4 items-center">
            <div className="flex items-center text-gray-700 font-bold"><Filter className="mr-2 h-5 w-5" /> Filters</div>
            
            <select 
              value={filters.type} 
              onChange={(e) => setFilters({...filters, type: e.target.value})}
              className="form-select block w-full md:w-auto rounded-md border-gray-300 shadow-sm focus:border-emerald-500 focus:ring-emerald-500 text-sm py-2"
            >
              <option value="all">All Types</option>
              <option value="flat">Flats</option>
              <option value="duplex">Duplexes</option>
              <option value="land">Land</option>
              <option value="shop">Commercial</option>
            </select>

            <select 
              value={filters.status} 
              onChange={(e) => setFilters({...filters, status: e.target.value})}
              className="form-select block w-full md:w-auto rounded-md border-gray-300 shadow-sm focus:border-emerald-500 focus:ring-emerald-500 text-sm py-2"
            >
              <option value="all">For Rent & Sale</option>
              <option value="rent">For Rent</option>
              <option value="sale">For Sale</option>
            </select>

            <input 
              type="number" 
              placeholder="Max Price (₦)"
              value={filters.maxPrice}
              onChange={(e) => setFilters({...filters, maxPrice: e.target.value})}
              className="form-input block w-full md:w-auto rounded-md border-gray-300 shadow-sm focus:border-emerald-500 focus:ring-emerald-500 text-sm py-2"
            />
            
            <input 
              type="text" 
              placeholder="Location (e.g. Lekki)"
              value={filters.location}
              onChange={(e) => setFilters({...filters, location: e.target.value})}
              className="form-input block w-full md:w-auto rounded-md border-gray-300 shadow-sm focus:border-emerald-500 focus:ring-emerald-500 text-sm py-2"
            />
         </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-8">
        {filteredProperties.length > 0 ? (
          filteredProperties.map(p => <PropertyCard key={p.id} property={p} />)
        ) : (
          <div className="col-span-full text-center py-20 text-gray-500">
            <Home className="h-16 w-16 mx-auto text-gray-300 mb-4" />
            <h3 className="text-xl font-medium">No properties found</h3>
            <p>Try adjusting your filters to see more results.</p>
          </div>
        )}
      </div>
    </div>
  );

  // --- Main Render ---
  return (
    <div className="min-h-screen bg-gray-50 font-sans text-gray-900">
      {view !== 'chat' && <Navbar />}
      
      <main>
        {view === 'home' && <Home />}
        {view === 'browse' && <BrowseView />}
        {view === 'details' && <PropertyDetailsView />}
        {view === 'auth' && <AuthView />}
        {view === 'dashboard' && <Dashboard />}
        {view === 'legal' && <LegalServicesView />}
        {view === 'chat' && <ChatView />}
      </main>

      {view === 'home' && (
        <section className="py-16 bg-white">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
            <h2 className="text-3xl font-extrabold text-gray-900 text-center mb-12">Featured Properties</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-8">
              {properties.slice(0, 3).map(p => <PropertyCard key={p.id} property={p} />)}
            </div>
            <div className="text-center mt-12">
              <button onClick={() => setView('browse')} className="text-emerald-600 font-bold hover:text-emerald-700">View All Properties →</button>
            </div>
          </div>
        </section>
      )}

      {view !== 'chat' && (
        <footer className="bg-gray-900 text-white py-12">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 grid grid-cols-1 md:grid-cols-4 gap-8">
            <div className="col-span-1 md:col-span-2">
               <span className="text-2xl font-bold font-poppins text-white">Kay<span className="text-emerald-500">Cribs</span></span>
               <p className="mt-4 text-gray-400 text-sm max-w-xs">
                 The safest way to buy, sell, and rent properties in Nigeria. Verified agents, legal protection, and peace of mind.
               </p>
            </div>
            <div>
              <h4 className="text-lg font-bold mb-4">Quick Links</h4>
              <ul className="space-y-2 text-gray-400 text-sm">
                <li className="hover:text-white cursor-pointer" onClick={() => setView('browse')}>Browse Properties</li>
                <li className="hover:text-white cursor-pointer" onClick={() => setView('legal')}>Legal Services</li>
                <li className="hover:text-white cursor-pointer">About Us</li>
              </ul>
            </div>
            <div>
              <h4 className="text-lg font-bold mb-4">Contact</h4>
              <ul className="space-y-2 text-gray-400 text-sm">
                <li>support@kaycribs.com</li>
                <li>+234 800 KAY CRIBS</li>
                <li>Victoria Island, Lagos</li>
              </ul>
            </div>
          </div>
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 mt-12 pt-8 border-t border-gray-800 text-center text-gray-500 text-sm">
            © 2024 KayCribs Real Estate. All rights reserved.
          </div>
        </footer>
      )}
    </div>
  );
}