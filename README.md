# Jana Seva – AI-Powered Grievance Management System

<p align="center">
  <strong>Making Public Grievance Redressal Smarter, Faster, and More Transparent.</strong>
</p>

## About the Project

**Jana Seva** is an AI-powered grievance management platform designed to simplify the process of reporting, tracking, categorizing, and resolving public complaints.

Citizens often face difficulties identifying the appropriate government department, submitting complaints, and tracking their resolution status. Jana Seva addresses these challenges through a centralized digital platform that uses Artificial Intelligence to assist with grievance classification, duplicate detection, and complaint routing.

Our goal is to make public service delivery more accessible, transparent, and efficient.

## Problem Statement

Traditional grievance management systems often face challenges such as:

- Difficulty identifying the appropriate department for a complaint.
- Manual complaint categorization and routing.
- Duplicate complaints about the same issue.
- Limited transparency in grievance tracking.
- Language and accessibility barriers for citizens.
- Delays in communication between citizens and responsible authorities.

## Our Solution

Jana Seva provides an integrated platform connecting citizens, officers, and administrators.

### Key Features

**1. Citizen Dashboard**
- Secure citizen authentication.
- Submit and manage grievances.
- View grievance status and history.
- Track recent complaints through a personalized dashboard.

**2. AI-Powered Complaint Classification**
- Automatically analyzes complaint descriptions.
- Predicts relevant complaint categories.
- Supports department identification and prioritization.
- Uses a local classification model with support for external AI integration.

**3. Duplicate Complaint Detection**
- Helps identify potentially repeated complaints.
- Reduces redundant grievance entries.
- Supports more efficient complaint processing.

**4. Voice-Based Complaint Submission**
- Enables voice-based complaint input.
- Integrates speech-to-text functionality.
- Helps make grievance submission more accessible.

**5. Department and Officer Management**
- Supports department-oriented grievance routing.
- Provides role-based access.
- Helps officers manage assigned grievances.

**6. Multilingual Support**
- Provides English and Telugu interface translations.
- Aims to make digital grievance services more accessible.

**7. Secure Backend**
- Authentication and authorization middleware.
- Role-based access control.
- Database-backed grievance management.
- Protected API endpoints.

## Technology Stack

| Layer | Technologies |
|---|---|
| Frontend | React.js, Vite, JavaScript |
| Styling | CSS, Tailwind CSS |
| Backend | Node.js, Express.js |
| Database | PostgreSQL |
| ORM | Prisma |
| AI/ML | JavaScript-based complaint classification |
| Speech Processing | OpenAI Speech-to-Text API integration |
| Authentication | JWT |
| Version Control | Git and GitHub |

## System Architecture

```text
             CITIZEN / OFFICER / ADMIN
                       |
                       v
                REACT FRONTEND
                  (Vite + CSS)
                       |
                       v
                 EXPRESS API
                       |
          +------------+------------+
          |            |            |
          v            v            v
      AUTH API     GRIEVANCE     TRANSCRIPTION
                     API             API
          |            |
          |            v
          |       AI CLASSIFIER
          |            |
          |            v
          |     CATEGORY MAPPING
          |            |
          |            v
          |      COMPLAINT ROUTING
          |            |
          +------------+
                       |
                       v
                PRISMA ORM
                       |
                       v
                 POSTGRESQL
```

## Project Structure

```text
JanaSeva/
│
├── backend/
│   ├── ai/
│   │   ├── data/
│   │   ├── archive/
│   │   ├── model.json
│   │   └── train.cjs
│   │
│   ├── docs/
│   ├── prisma/
│   │   ├── migrations/
│   │   ├── schema.prisma
│   │   └── seed.js
│   │
│   ├── src/
│   │   ├── config/
│   │   ├── middleware/
│   │   ├── routes/
│   │   ├── services/
│   │   └── utils/
│   │
│   ├── tests/
│   ├── .env.example
│   └── package.json
│
├── frontend/
│   ├── src/
│   │   ├── components/
│   │   ├── context/
│   │   ├── data/
│   │   ├── pages/
│   │   ├── services/
│   │   └── translations/
│   │
│   ├── .env.example
│   └── package.json
│
├── .gitignore
├── LICENSE
└── README.md
```

## Installation and Setup

### Prerequisites

Make sure you have installed:

- Node.js and npm
- PostgreSQL
- Git
- A code editor such as Visual Studio Code

### 1. Clone the Repository

```bash
git clone https://github.com/smily12345/JanaSeva.git
cd JanaSeva
```

### 2. Backend Setup

```bash
cd backend
npm install
```

Create a `.env` file using `.env.example` as a reference.

Configure the required environment variables:

```env
NODE_ENV=development
PORT=4000
DATABASE_URL="postgresql://USERNAME:PASSWORD@localhost:5432/janaseva"
JWT_SECRET=your_secure_random_secret
JWT_EXPIRES_IN=1d
CORS_ORIGINS=http://localhost:5173
OPENAI_API_KEY=your_api_key_if_required
```

Replace the database username, password, and other values with your local configuration. Keep actual credentials private.

Generate the Prisma client and apply database migrations:

```bash
npx prisma generate
npx prisma migrate deploy
```

Start the backend using the development script defined in `backend/package.json`:

```bash
npm run dev
```

### 3. Frontend Setup

Open another terminal:

```bash
cd frontend
npm install
```

Create a `.env` file using `.env.example`:

```env
VITE_API_BASE_URL=http://localhost:4000
VITE_USE_MOCKS=false
```

Start the frontend:

```bash
npm run dev
```

The frontend development server will generally be available at:

`http://localhost:5173`

The backend runs on port `4000`.

## Security

- Sensitive environment variables are excluded from version control.
- JWT-based authentication is used.
- Role-based access controls protect restricted functionality.
- Backend APIs validate and process requests.
- API credentials must be stored only on the backend.

**Never upload `.env` files, API keys, passwords, or database credentials to GitHub.**

## Future Enhancements

- Advanced AI-based complaint understanding.
- Improved duplicate detection using semantic similarity.
- Real-time grievance status notifications.
- Analytics dashboards for government departments.
- Improved support for regional languages.
- Mobile-friendly citizen services.
- Integration with additional public service platforms.

## Project Vision

We believe technology should make government services more accessible to every citizen.

Jana Seva aims to bridge the gap between citizens and public authorities by combining digital grievance management with AI-assisted processing.

**Our vision: Every complaint deserves attention. Every citizen deserves a response.**

---

## License

This project is licensed under the **MIT License**. See the [LICENSE](LICENSE) file for details.

## Repository

GitHub: https://github.com/smily12345/JanaSeva

**Jana Seva – Technology for the People.**
