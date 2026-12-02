# Student Marketplace

A student-to-student marketplace for used textbooks, calculators, lab equipment, and other campus items. The front end uses HTML, CSS, and JavaScript. Firebase Authentication manages demo accounts, and Cloud Firestore stores listings, purchases, and inquiries.

## Run the project

1. Open the project in VS Code.
2. Start a local web server, for example with the Live Server extension.
3. Open the local `index.html` URL. Do not open the page directly as a `file://` URL because the JavaScript uses ES modules.

The supplied Firebase web configuration is in `src/firebase-config.js`. If using your own Firebase project, replace those values with your project's web app configuration.

## Firebase setup

In the Firebase console for the configured project:

1. Enable **Authentication → Email/Password**.
2. Create a **Cloud Firestore** database.
3. Publish the rules from `firestore.rules` in the Firestore Rules tab.

Listings and open item requests are public to browse. Signing in is required to post items or requests, use checkout, and send inquiries. Checkout records a selected payment option and updates purchase history; it does not process payments or collect payment details. Other students can respond to a request privately through the Inquiries feature. Passwords are handled by Firebase Authentication and are not stored by this app's JavaScript.

## Pages and files

- `index.html`: home page and marketplace introduction.
- `buy.html`: search, filter, sort, browse items, use checkout, post item requests, and respond to requests from other students.
- `sell.html`: post an item with quality and up to three optional photos.
- `history.html`: buyer purchase history.
- `seller-history.html`: edit or remove available listings and see which items sold.
- `inquiries.html`: contact sellers, view sent inquiries, and review messages received from buyers.
- `login.html`: create an account, sign in, and request a password reset.
- `src/app.js`: page behavior and Firebase connections.
- `src/firebase-config.js`: Firebase web app configuration.
- `src/style.css`: shared page styling.
- `firestore.rules`: access rules for Firestore data, including item requests.

Product photos are resized in the browser and saved with listing data. The app is a learning project; review Firebase security rules and project settings before using it with real users.
