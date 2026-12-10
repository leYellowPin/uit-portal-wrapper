# UIT Portal Wrapper

A desktop wrapper for the UIT portal built with Electron.

## Getting Started

### Prerequisites

- [Node.js](https://nodejs.org/) (v22.12.0 or higher recommended)
- npm

### Installation

1. Clone the repository:
   ```bash
   git clone https://github.com/your-username/uit-portal-wrapper.git
   cd uit-portal-wrapper
   ```

2. Install dependencies:
   ```bash
   npm install
   ```

3. Run the application:
   ```bash
   npm start
   ```

## Building from Source

   ```bash
   npm run make
   ```

## Custom Subject Colors (Schedule Page)

Edit `src/config/subject-colors.json` to control the colors used by event cards, the subject list, and the mini-calendar dots.

- `palette`: the list of colors. Each color has `id` and `light`/`dark` variants (`bg`, `border`, `accent`, `text`). Add as many entries as you want; they are assigned to subjects automatically.
- `subjects`: pin a subject code to a specific color. The key is the subject part of the class code (`IT001.N11` → `IT001`). The value can be:
  - a palette index: `"IT001": 0`
  - a palette id: `"IT002": "teal"`
  - a custom hex color: `"IT003": "#ff8800"` (applies to both light and dark themes)

```json
{
  "subjects": {
    "IT001": 0,
    "IT002": "violet",
    "IT003": "#ff8800"
  }
}
```

Restart the app after editing the file.

## License

This project is licensed under the MIT License.
