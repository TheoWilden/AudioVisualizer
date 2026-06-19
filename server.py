import http.server
import socketserver
import urllib.parse
import json
import os
import sys
import shutil

# Prepend local bin directory to system PATH so that yt-dlp can locate the local ffmpeg binary
bin_dir = os.path.abspath(os.path.join(os.path.dirname(__file__), 'bin'))
os.environ["PATH"] = bin_dir + os.pathsep + os.environ.get("PATH", "")

class CustomHandler(http.server.SimpleHTTPRequestHandler):
    def do_GET(self):
        parsed_url = urllib.parse.urlparse(self.path)
        
        # Handle the YouTube download API endpoint
        if parsed_url.path == '/api/download':
            query = urllib.parse.parse_qs(parsed_url.query)
            youtube_url = query.get('url', [None])[0]
            
            if not youtube_url:
                self.send_response(400)
                self.send_header('Content-Type', 'application/json')
                self.end_headers()
                self.wfile.write(json.dumps({'error': 'URL parameter is required'}).encode('utf-8'))
                return

            # Set headers for Server-Sent Events (SSE)
            self.send_response(200)
            self.send_header('Content-Type', 'text/event-stream')
            self.send_header('Cache-Control', 'no-cache')
            self.send_header('Connection', 'keep-alive')
            # Enable CORS just in case
            self.send_header('Access-Control-Allow-Origin', '*')
            self.end_headers()
            
            # Helper to write SSE messages
            def send_sse(data):
                try:
                    self.wfile.write(f"data: {json.dumps(data)}\n\n".encode('utf-8'))
                    self.wfile.flush()
                except Exception:
                    # Client disconnected
                    return False
                return True

            send_sse({'status': 'initializing', 'message': 'Checking backend dependencies...'})

            try:
                # Auto-install yt-dlp if it is not installed
                try:
                    import yt_dlp
                except ImportError:
                    send_sse({'status': 'initializing', 'message': 'yt-dlp library not found. Installing...'})
                    import subprocess
                    subprocess.check_call([sys.executable, "-m", "pip", "install", "--user", "yt-dlp"])
                    import yt_dlp
                
                # Create downloads folder if it does not exist
                os.makedirs('downloads', exist_ok=True)
                
                # Check for ffmpeg in PATH (which includes our local bin folder)
                ffmpeg_available = shutil.which('ffmpeg') is not None
                if ffmpeg_available:
                    send_sse({'status': 'initializing', 'message': 'FFmpeg found. Quality transcoding enabled.'})
                else:
                    send_sse({'status': 'initializing', 'message': 'FFmpeg not found. Downloading raw audio stream...'})
                
                def progress_hook(d):
                    if d['status'] == 'downloading':
                        total = d.get('total_bytes') or d.get('total_bytes_estimate')
                        downloaded = d.get('downloaded_bytes', 0)
                        percent = round((downloaded / total) * 100, 1) if total else 0
                        
                        send_sse({
                            'status': 'downloading',
                            'percent': percent,
                            'downloaded': downloaded,
                            'total': total
                        })
                    elif d['status'] == 'finished':
                        send_sse({
                            'status': 'processing',
                            'percent': 100,
                            'message': 'Transcoding audio stream...' if ffmpeg_available else 'Finalizing download...'
                        })
                
                # yt-dlp options
                ydl_opts = {
                    'format': 'bestaudio/best',
                    'outtmpl': 'downloads/%(title)s.%(ext)s',
                    'restrictfilenames': True,
                    'noplaylist': True,
                    'progress_hooks': [progress_hook],
                    # Prevent writing metadata files, annotations, etc.
                    'writethumbnail': False,
                    'writeinfojson': False,
                    'quiet': True,
                    'no_warnings': True,
                }
                
                # Add ffmpeg postprocessing if available for high-quality MP3 conversion
                if ffmpeg_available:
                    ydl_opts['postprocessors'] = [{
                        'key': 'FFmpegExtractAudio',
                        'preferredcodec': 'mp3',
                        'preferredquality': '320', # 320kbps highest quality
                    }]
                
                with yt_dlp.YoutubeDL(ydl_opts) as ydl:
                    info = ydl.extract_info(youtube_url, download=True)
                    filename = ydl.prepare_filename(info)
                    
                    if ffmpeg_available:
                        # Extension will have changed to .mp3 after transcoding
                        base, _ = os.path.splitext(filename)
                        filename = base + '.mp3'
                    
                    # Compute relative URL path to downloaded file
                    rel_filename = os.path.relpath(filename, os.getcwd())
                    url_path = '/' + rel_filename.replace('\\', '/')
                    
                    send_sse({
                        'status': 'completed',
                        'percent': 100,
                        'title': info.get('title', 'YouTube Audio'),
                        'url': url_path
                    })
                    
            except Exception as e:
                send_sse({'status': 'error', 'error': str(e)})
                
        else:
            # Fall back to default handler behavior for serving static files
            super().do_GET()

if __name__ == '__main__':
    port = 8000
    if len(sys.argv) > 1:
        try:
            port = int(sys.argv[1])
        except ValueError:
            pass
            
    server_address = ('', port)
    
    # Use ThreadingHTTPServer so that download API requests do not block static file requests
    try:
        from http.server import ThreadingHTTPServer
        httpd = ThreadingHTTPServer(server_address, CustomHandler)
    except ImportError:
        # Fallback for Python versions < 3.7
        class ThreadingHTTPServer(socketserver.ThreadingMixIn, http.server.HTTPServer):
            pass
        httpd = ThreadingHTTPServer(server_address, CustomHandler)
        
    print(f"AudioVisualizer Server starting on http://localhost:{port}")
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\nStopping server.")
